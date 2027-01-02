use crate::file_utils::image_path;
use image::GenericImageView;
use pulldown_cmark::{Alignment, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const MAX_DOCX_IMAGE_CACHE: usize = 32 * 1024 * 1024;
const PAGE_WIDTH_DXA: u64 = 11_906;
const PAGE_HEIGHT_DXA: u64 = 16_838;
const PAGE_MARGIN_DXA: u64 = 1_440;
const CONTENT_WIDTH_DXA: u64 = PAGE_WIDTH_DXA - 2 * PAGE_MARGIN_DXA; // 9026 dxa
const FONT_HALF_POINTS: f64 = 22.0;

const TABLE_MAX_ROWS: usize = 32;
const TABLE_MAX_COLS: usize = 64;
const TABLE_MAX_CHARS: usize = 256;

#[derive(Clone)]
struct EmbeddedImage {
    rel_id: String,
    file_name: String,
    png_bytes: Vec<u8>,
    width_emu: u64,
    height_emu: u64,
}

#[derive(Clone)]
struct ExternalLinkRel {
    rel_id: String,
    url: String,
}

fn xml_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\u{FFFE}' | '\u{FFFF}' => {}
            c if (c as u32) < 0x20 && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}

fn is_safe_external_link(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| (c as u32) <= 0x20) {
        return false;
    }
    let low = trimmed.to_ascii_lowercase();
    low.starts_with("http://") || low.starts_with("https://") || low.starts_with("mailto:")
}

#[derive(Clone, Copy, Default)]
struct RunStyle<'a> {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
    hyperlink: bool,
    color_override: Option<&'a str>,
}

fn run_xml_styled(text: &str, st: RunStyle<'_>) -> String {
    let mut rpr = if st.code {
        String::from(
            "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:eastAsia=\"Microsoft YaHei\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F3EE\"/><w:sz w:val=\"20\"/>",
        )
    } else {
        String::from(
            "<w:rFonts w:ascii=\"Microsoft YaHei\" w:hAnsi=\"Microsoft YaHei\" w:eastAsia=\"Microsoft YaHei\"/>",
        )
    };
    if st.bold {
        rpr.push_str("<w:b/>");
    }
    if st.italic {
        rpr.push_str("<w:i/>");
    }
    if st.strike {
        rpr.push_str("<w:strike/>");
    }
    if let Some(c) = st.color_override {
        rpr.push_str(&format!("<w:color w:val=\"{}\"/>", c));
    } else if st.hyperlink {
        rpr.push_str("<w:color w:val=\"3E6452\"/><w:u w:val=\"single\"/>");
    }
    format!(
        "<w:r><w:rPr>{}</w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
        rpr,
        xml_escape(text)
    )
}

fn image_drawing_xml(img: &EmbeddedImage, doc_pr_id: usize) -> String {
    format!(
        "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">\
         <wp:extent cx=\"{cx}\" cy=\"{cy}\"/>\
         <wp:docPr id=\"{id}\" name=\"Image {id}\"/>\
         <a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\">\
         <a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
         <pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
         <pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"{fname}\"/><pic:cNvPicPr/></pic:nvPicPr>\
         <pic:blipFill><a:blip r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
         <pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\" {cy}\"/></a:xfrm>\
         <a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr>\
         </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
        cx = img.width_emu,
        cy = img.height_emu,
        id = doc_pr_id,
        fname = xml_escape(&img.file_name),
        rid = img.rel_id
    )
    .replace("cy=\" ", "cy=\"")
}

// =========================================================================
// Shared Content-Weighted Table Column Width Profiler (mirrors src/ui/table-layout.js)
// =========================================================================

fn sample_row_indices(len: usize) -> Vec<usize> {
    if len <= TABLE_MAX_ROWS {
        (0..len).collect()
    } else {
        (0..TABLE_MAX_ROWS)
            .map(|i| {
                ((i as f64) * ((len - 1) as f64) / ((TABLE_MAX_ROWS - 1) as f64)).round() as usize
            })
            .collect()
    }
}

fn content_visual_width(value: &str) -> f64 {
    let mut width = 0.0;
    for ch in value.chars().take(TABLE_MAX_CHARS) {
        if ch == '\n' || ch == '\r' {
            continue;
        }
        width += if (ch as u32) > 255 { 1.7 } else { 1.0 };
    }
    width
}

fn compute_table_dxa_grid(rows_text: &[Vec<String>], has_media: bool) -> (u64, Option<Vec<u64>>) {
    if rows_text.is_empty() || rows_text.iter().any(|r| r.len() > TABLE_MAX_COLS) {
        return (CONTENT_WIDTH_DXA, None);
    }
    let chosen = sample_row_indices(rows_text.len());
    let col_count = chosen
        .iter()
        .filter_map(|&idx| rows_text.get(idx).map(|r| r.len()))
        .max()
        .unwrap_or(0)
        .min(TABLE_MAX_COLS);
    if col_count == 0 {
        return (CONTENT_WIDTH_DXA, None);
    }
    let mut sums = vec![0.0f64; col_count];
    let mut maxes = vec![6.0f64; col_count];
    let mut seen = vec![0usize; col_count];
    for &row_idx in &chosen {
        let row = &rows_text[row_idx];
        for col in 0..col_count {
            let cell = row.get(col).map(|s| s.as_str()).unwrap_or("");
            let nat = content_visual_width(cell);
            let clamped = nat.clamp(6.0, 48.0);
            sums[col] += clamped;
            if clamped > maxes[col] {
                maxes[col] = clamped;
            }
            seen[col] += 1;
        }
    }
    let weights: Vec<f64> = (0..col_count)
        .map(|i| {
            let avg = sums[i] / (seen[i].max(1) as f64);
            (maxes[i] * 0.65 + avg * 0.35).max(7.0)
        })
        .collect();
    let total_weight: f64 = weights.iter().sum();
    if total_weight <= 0.0 {
        return (CONTENT_WIDTH_DXA, None);
    }
    let pct_widths: Vec<f64> = weights.iter().map(|w| w / total_weight * 100.0).collect();
    let raw_em = (0..col_count)
        .map(|i| (maxes[i] * 0.6 + 2.0) * 100.0 / pct_widths[i])
        .fold(0.0f64, f64::max);
    let width_em = (raw_em * 10.0).ceil() / 10.0;
    let total_width = if !has_media && width_em > 0.0 {
        ((width_em * FONT_HALF_POINTS * 10.0).round() as u64)
            .clamp(1_800, CONTENT_WIDTH_DXA)
    } else {
        CONTENT_WIDTH_DXA
    };

    let mut cumulative = 0.0f64;
    let mut previous: u64 = 0;
    let mut grid = Vec::with_capacity(col_count);
    for (idx, &pct) in pct_widths.iter().enumerate() {
        cumulative += pct;
        let edge = if idx + 1 == col_count {
            total_width
        } else {
            ((total_width as f64) * cumulative / 100.0).round() as u64
        };
        let col_w = edge.saturating_sub(previous).max(120);
        previous = edge;
        grid.push(col_w);
    }
    let exact_total: u64 = grid.iter().sum();
    (exact_total, Some(grid))
}

// =========================================================================
// Conservative Top-Level :::callout Scanner (mirrors src/ui/callout-syntax.js)
// =========================================================================

enum DocSegment {
    Normal(String),
    Callout { marker: String, body: String },
}

fn is_html_block_tag(name: &str) -> bool {
    matches!(
        name,
        "address" | "article" | "aside" | "base" | "basefont" | "blockquote" | "body" | "caption"
            | "center" | "col" | "colgroup" | "dd" | "details" | "dialog" | "dir" | "div" | "dl"
            | "dt" | "fieldset" | "figcaption" | "figure" | "footer" | "form" | "frame"
            | "frameset" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "head" | "header" | "hr"
            | "html" | "iframe" | "legend" | "li" | "link" | "main" | "menu" | "menuitem" | "nav"
            | "noframes" | "ol" | "optgroup" | "option" | "p" | "param" | "search" | "section"
            | "summary" | "table" | "tbody" | "td" | "tfoot" | "th" | "thead" | "title" | "tr"
            | "track" | "ul"
    )
}

enum HtmlSkipState {
    UntilSubstr(&'static str),
    UntilCloseTag(String),
    UntilBlank,
}

fn html_block_start(trimmed_indent: &str) -> Option<HtmlSkipState> {
    if trimmed_indent.starts_with("<!--") {
        return Some(HtmlSkipState::UntilSubstr("-->"));
    }
    if trimmed_indent.starts_with("<?") {
        return Some(HtmlSkipState::UntilSubstr("?>"));
    }
    if trimmed_indent.starts_with("<![CDATA[") {
        return Some(HtmlSkipState::UntilSubstr("]]>"));
    }
    if trimmed_indent.starts_with("<!")
        && trimmed_indent
            .as_bytes()
            .get(2)
            .map(|b| b.is_ascii_uppercase())
            .unwrap_or(false)
    {
        return Some(HtmlSkipState::UntilSubstr(">"));
    }
    let bytes = trimmed_indent.as_bytes();
    if bytes.first() != Some(&b'<') {
        return None;
    }
    let mut pos = 1;
    let closing = bytes.get(pos) == Some(&b'/');
    if closing {
        pos += 1;
    }
    let name_start = pos;
    while pos < bytes.len() && (bytes[pos].is_ascii_alphanumeric() || bytes[pos] == b'-') {
        pos += 1;
    }
    if pos == name_start {
        return None;
    }
    let tag_lower = trimmed_indent[name_start..pos].to_ascii_lowercase();
    let boundary_ok = match bytes.get(pos) {
        None => true,
        Some(b' ' | b'\t' | b'>') => true,
        Some(b'/') => !closing && bytes.get(pos + 1) == Some(&b'>'),
        _ => false,
    };
    if !boundary_ok {
        return None;
    }
    if !closing && matches!(tag_lower.as_str(), "script" | "pre" | "style" | "textarea") {
        return Some(HtmlSkipState::UntilCloseTag(format!("</{}", tag_lower)));
    }
    if is_html_block_tag(&tag_lower) {
        return Some(HtmlSkipState::UntilBlank);
    }
    let te = trimmed_indent.trim_end();
    if te.ends_with('>') && te.len() >= 3 && !te[1..te.len() - 1].contains(['<', '>']) {
        return Some(HtmlSkipState::UntilBlank);
    }
    None
}

fn html_block_ends(state: &HtmlSkipState, line: &str) -> bool {
    match state {
        HtmlSkipState::UntilSubstr(pat) => line.contains(pat),
        HtmlSkipState::UntilBlank => line.trim().is_empty(),
        HtmlSkipState::UntilCloseTag(close_prefix) => {
            let low = line.to_ascii_lowercase();
            if let Some(idx) = low.find(close_prefix.as_str()) {
                let rest = &low[idx + close_prefix.len()..];
                let trimmed = rest.trim_start_matches([' ', '\t']);
                trimmed.starts_with('>')
            } else {
                false
            }
        }
    }
}

fn parse_fence_line(line: &str) -> Option<(u8, usize, &str)> {
    let trimmed = line.strip_prefix("   ")
        .or_else(|| line.strip_prefix("  "))
        .or_else(|| line.strip_prefix(' '))
        .unwrap_or(line);
    let b = trimmed.as_bytes();
    let first = *b.first()?;
    if first != b'`' && first != b'~' {
        return None;
    }
    let len = b.iter().take_while(|&&c| c == first).count();
    if len < 3 {
        return None;
    }
    let rest = &trimmed[len..];
    if first == b'`' && rest.contains('`') {
        return None;
    }
    Some((first, len, rest))
}

fn parse_directive_opener(line: &str) -> Option<(&str, &str)> {
    let after = line.strip_prefix(":::")?;
    let bytes = after.as_bytes();
    if !bytes.first().map(|b| b.is_ascii_alphabetic()).unwrap_or(false) {
        return None;
    }
    let mut i = 1;
    while i < bytes.len()
        && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_' || bytes[i] == b'-')
    {
        i += 1;
    }
    let name = &after[..i];
    let rest = &after[i..];
    if rest.is_empty() {
        return Some((name, ""));
    }
    if !rest.starts_with([' ', '\t']) {
        return None;
    }
    Some((name, rest.trim()))
}

fn extract_canonical_reference_defs(normal_markdown: &str) -> String {
    if !normal_markdown.contains("]:") {
        return String::new();
    }
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);
    let parser = Parser::new_ext(normal_markdown, opts);
    let mut lines = Vec::new();
    for (label, def) in parser.reference_definitions().iter() {
        let mut esc_label = String::with_capacity(label.len());
        for ch in label.chars() {
            if matches!(ch, '\\' | '[' | ']') {
                esc_label.push('\\');
            }
            esc_label.push(ch);
        }
        let mut esc_dest = String::with_capacity(def.dest.len());
        for ch in def.dest.chars() {
            match ch {
                '<' => esc_dest.push_str("%3C"),
                '>' => esc_dest.push_str("%3E"),
                '\r' | '\n' => {}
                c => esc_dest.push(c),
            }
        }
        let mut line = format!("[{}]: <{}>", esc_label, esc_dest);
        if let Some(ref title) = def.title {
            let clean_title: String = title
                .chars()
                .map(|c| match c {
                    '\r' | '\n' => ' ',
                    '"' => '\'',
                    '\\' => '/',
                    other => other,
                })
                .collect();
            line.push_str(&format!(" \"{}\"", clean_title));
        }
        lines.push(line);
    }
    lines.sort();
    lines.join("\n")
}

fn split_callout_segments(text: &str) -> (Vec<DocSegment>, String) {
    let mut segments = Vec::new();
    if !text.contains(":::callout") {
        return (vec![DocSegment::Normal(text.to_string())], String::new());
    }

    struct ActiveCallout {
        valid: bool,
        start: usize,
        body_start: usize,
        marker: String,
    }

    let mut pos = 0usize;
    let mut line_no = 0usize;
    let mut fence: Option<(u8, usize)> = None;
    let mut html: Option<HtmlSkipState> = None;
    let mut active: Option<ActiveCallout> = None;
    let mut depth = 0usize;
    let mut prev_blank = true;
    let mut callouts: Vec<(usize, usize, String, String)> = Vec::new();

    while pos < text.len() {
        let start = pos;
        let nl = text[start..].find('\n').map(|o| start + o);
        let end = nl.map(|n| n + 1).unwrap_or(text.len());
        let content_end = match nl {
            Some(n) if n > start && text.as_bytes()[n - 1] == b'\r' => n - 1,
            Some(n) => n,
            None => text.len(),
        };
        let mut line = &text[start..content_end];
        let mut semantic_start = start;
        if start == 0 && line.starts_with('\u{feff}') {
            line = &line['\u{feff}'.len_utf8()..];
            semantic_start += '\u{feff}'.len_utf8();
        }
        pos = end;
        let cur_line = line_no;
        line_no += 1;
        let can_open = cur_line == 0 || prev_blank;
        prev_blank = line.bytes().all(|b| b == b' ' || b == b'\t');

        if line.contains('\r') {
            continue;
        }
        if let Some((fch, flen)) = fence {
            if let Some((ch, len, rest)) = parse_fence_line(line) {
                if ch == fch && len >= flen && rest.bytes().all(|b| b == b' ' || b == b'\t') {
                    fence = None;
                }
            }
            continue;
        }
        if let Some(ref hstate) = html {
            if html_block_ends(hstate, line) {
                html = None;
            }
            continue;
        }
        if line.starts_with("    ") || line.starts_with('\t') {
            continue;
        }
        if let Some((ch, len, _)) = parse_fence_line(line) {
            fence = Some((ch, len));
            continue;
        }
        let unindented = line
            .strip_prefix("   ")
            .or_else(|| line.strip_prefix("  "))
            .or_else(|| line.strip_prefix(' '))
            .unwrap_or(line);
        if let Some(h) = html_block_start(unindented) {
            if !html_block_ends(&h, line) {
                html = Some(h);
            }
            continue;
        }
        if let Some((name, marker)) = parse_directive_opener(line) {
            if depth > 0 {
                depth += 1;
                if let Some(ref mut act) = active {
                    act.valid = false;
                }
            } else if can_open {
                depth = 1;
                active = Some(ActiveCallout {
                    valid: name == "callout",
                    start: semantic_start,
                    body_start: end,
                    marker: marker.to_string(),
                });
            }
            continue;
        }
        if depth > 0
            && line.starts_with(":::")
            && line[3..].bytes().all(|b| b == b' ' || b == b'\t')
        {
            depth -= 1;
            if depth == 0 {
                if let Some(act) = active.take() {
                    if act.valid {
                        callouts.push((
                            act.start,
                            end,
                            act.marker,
                            text[act.body_start..start].to_string(),
                        ));
                    }
                }
            }
        }
    }

    if callouts.is_empty() {
        return (vec![DocSegment::Normal(text.to_string())], String::new());
    }

    let mut cursor = 0usize;
    let mut normal_joined = String::new();
    for (c_start, c_end, marker, body) in callouts {
        if c_start > cursor {
            let chunk = text[cursor..c_start].to_string();
            normal_joined.push_str(&chunk);
            normal_joined.push_str("\n\n");
            segments.push(DocSegment::Normal(chunk));
        }
        segments.push(DocSegment::Callout { marker, body });
        cursor = c_end;
    }
    if cursor < text.len() {
        let tail = text[cursor..].to_string();
        normal_joined.push_str(&tail);
        segments.push(DocSegment::Normal(tail));
    }
    let ref_defs = extract_canonical_reference_defs(&normal_joined);
    (segments, ref_defs)
}

struct DocxBuildCtx<'a> {
    doc_dir: Option<&'a Path>,
    body: String,
    images: Vec<EmbeddedImage>,
    image_cache: HashMap<String, usize>,
    cached_bytes: usize,
    next_doc_pr: usize,
    links: Vec<ExternalLinkRel>,
    link_map: HashMap<String, String>,
}

impl<'a> DocxBuildCtx<'a> {
    fn register_external_link(&mut self, url: &str) -> String {
        let key = url.trim().to_string();
        if let Some(existing) = self.link_map.get(&key) {
            return existing.clone();
        }
        let rid = format!("rIdLink{}", self.links.len() + 1);
        self.link_map.insert(key.clone(), rid.clone());
        self.links.push(ExternalLinkRel {
            rel_id: rid.clone(),
            url: key,
        });
        rid
    }

    fn resolve_and_embed_image(&mut self, dest_url: &str) -> Option<usize> {
        let dir = self.doc_dir?;
        let resolved = image_path(dir, dest_url).ok()?;
        let key = resolved.to_string_lossy().to_lowercase();
        if let Some(&existing) = self.image_cache.get(&key) {
            return Some(existing);
        }
        if self.cached_bytes >= MAX_DOCX_IMAGE_CACHE {
            return None;
        }
        let raw = fs::read(&resolved).ok()?;
        let img = image::load_from_memory(&raw).ok()?;
        let (w, h) = img.dimensions();
        let mut png_buf = Cursor::new(Vec::new());
        img.write_to(&mut png_buf, image::ImageFormat::Png).ok()?;
        let png_bytes = png_buf.into_inner();
        if self.cached_bytes + png_bytes.len() > MAX_DOCX_IMAGE_CACHE {
            return None;
        }
        let max_w_emu: u64 = 5_400_000;
        let nat_w = (w as u64).max(1) * 9525;
        let nat_h = (h as u64).max(1) * 9525;
        let (cx, cy) = if nat_w > max_w_emu {
            let ratio = max_w_emu as f64 / nat_w as f64;
            (max_w_emu, (nat_h as f64 * ratio) as u64)
        } else {
            (nat_w, nat_h)
        };
        let idx = self.images.len();
        let rel_id = format!("rIdImg{}", idx + 1);
        let file_name = format!("image{}.png", idx + 1);
        self.cached_bytes += png_bytes.len();
        self.image_cache.insert(key, idx);
        self.images.push(EmbeddedImage {
            rel_id,
            file_name,
            png_bytes,
            width_emu: cx,
            height_emu: cy,
        });
        Some(idx)
    }

    fn render_markdown_chunk(&mut self, chunk: &str, in_callout: bool) {
        let mut opts = Options::empty();
        opts.insert(Options::ENABLE_TABLES);
        opts.insert(Options::ENABLE_STRIKETHROUGH);
        opts.insert(Options::ENABLE_TASKLISTS);

        let mut bold = false;
        let mut italic = false;
        let mut strike = false;
        let mut in_image = false;
        let mut current_image_embedded = false;
        let mut image_alt_buf = String::new();
        let mut active_link_rid: Option<String> = None;
        let mut link_runs_buf = String::new();

        let mut in_code_block = false;
        let mut code_buf = String::new();
        let mut code_lang = String::new();
        let mut quote_depth = 0usize;
        let mut list_stack: Vec<Option<u64>> = Vec::new();
        let mut pending_list_prefix: Option<String> = None;

        // Table builder state: (is_header, cells_xml, cells_plain_text)
        let mut table_rows: Vec<(bool, Vec<String>, Vec<String>)> = Vec::new();
        let mut current_row_xml: Vec<String> = Vec::new();
        let mut current_row_text: Vec<String> = Vec::new();
        let mut current_cell_runs = String::new();
        let mut current_cell_plain = String::new();
        let mut table_has_media = false;
        let mut in_table_head = false;
        let mut in_table_cell = false;
        let mut table_alignments: Vec<Alignment> = Vec::new();

        let mut para_open = false;
        let mut para_runs = String::new();
        let mut para_style: Option<String> = None;

        let push_target = |xml: &str,
                           in_cell: bool,
                           active_link: &Option<String>,
                           link_buf: &mut String,
                           cell_runs: &mut String,
                           p_open: &mut bool,
                           p_runs: &mut String| {
            if active_link.is_some() {
                link_buf.push_str(xml);
            } else if in_cell {
                cell_runs.push_str(xml);
            } else {
                if !*p_open {
                    *p_open = true;
                }
                p_runs.push_str(xml);
            }
        };

        let flush_para = |body: &mut String,
                          p_open: &mut bool,
                          p_runs: &mut String,
                          p_style: &mut Option<String>,
                          q_depth: usize,
                          callout: bool| {
            if !*p_open {
                return;
            }
            let mut ppr = String::new();
            if let Some(ref st) = *p_style {
                ppr.push_str(&format!("<w:pStyle w:val=\"{}\"/>", st));
            }
            if q_depth > 0 || callout {
                let indent = if q_depth > 0 { 420 * q_depth } else { 240 };
                ppr.push_str(&format!("<w:ind w:left=\"{}\"/>", indent));
            }
            if callout {
                ppr.push_str(
                    "<w:pBdr><w:left w:val=\"single\" w:sz=\"16\" w:space=\"10\" w:color=\"B89035\"/></w:pBdr>\
                     <w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FFF8E7\"/>",
                );
            } else if q_depth > 0 {
                ppr.push_str(
                    "<w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"6F956C\"/></w:pBdr>",
                );
            }
            ppr.push_str("<w:spacing w:after=\"120\" w:line=\"300\" w:lineRule=\"auto\"/>");
            body.push_str(&format!("<w:p><w:pPr>{}</w:pPr>{}</w:p>", ppr, p_runs));
            p_runs.clear();
            *p_style = None;
            *p_open = false;
        };

        for event in Parser::new_ext(chunk, opts) {
            match event {
                Event::Start(Tag::Heading { level, .. }) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    let n = match level {
                        HeadingLevel::H1 => 1,
                        HeadingLevel::H2 => 2,
                        HeadingLevel::H3 => 3,
                        HeadingLevel::H4 => 4,
                        HeadingLevel::H5 => 5,
                        HeadingLevel::H6 => 6,
                    };
                    para_style = Some(format!("Heading{}", n));
                    para_open = true;
                }
                Event::End(TagEnd::Heading(_)) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                }
                Event::Start(Tag::Paragraph) => {
                    if !in_table_cell {
                        flush_para(
                            &mut self.body,
                            &mut para_open,
                            &mut para_runs,
                            &mut para_style,
                            quote_depth,
                            in_callout,
                        );
                        para_open = true;
                        if let Some(prefix) = pending_list_prefix.take() {
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                    }
                }
                Event::End(TagEnd::Paragraph) => {
                    if !in_table_cell {
                        flush_para(
                            &mut self.body,
                            &mut para_open,
                            &mut para_runs,
                            &mut para_style,
                            quote_depth,
                            in_callout,
                        );
                    }
                }
                Event::Start(Tag::BlockQuote(_)) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    quote_depth += 1;
                }
                Event::End(TagEnd::BlockQuote(_)) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    quote_depth = quote_depth.saturating_sub(1);
                }
                Event::Start(Tag::CodeBlock(kind)) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    in_code_block = true;
                    code_buf.clear();
                    code_lang = match kind {
                        CodeBlockKind::Fenced(l) => l.to_string(),
                        CodeBlockKind::Indented => String::new(),
                    };
                }
                Event::End(TagEnd::CodeBlock) => {
                    in_code_block = false;
                    let mut code_runs = String::new();
                    let lang_trimmed = code_lang.trim();
                    if !lang_trimmed.is_empty() {
                        code_runs.push_str(&run_xml_styled(
                            &format!("[{}]", lang_trimmed),
                            RunStyle {
                                bold: true,
                                code: true,
                                ..Default::default()
                            },
                        ));
                        code_runs.push_str("<w:r><w:br/></w:r>");
                    }
                    let lines: Vec<&str> = code_buf.trim_end_matches('\n').split('\n').collect();
                    for (idx, line) in lines.iter().enumerate() {
                        if idx > 0 {
                            code_runs.push_str("<w:r><w:br/></w:r>");
                        }
                        code_runs.push_str(&run_xml_styled(
                            line,
                            RunStyle {
                                code: true,
                                ..Default::default()
                            },
                        ));
                    }
                    let left_bdr = if in_callout {
                        "<w:left w:val=\"single\" w:sz=\"16\" w:space=\"10\" w:color=\"B89035\"/>"
                    } else {
                        "<w:left w:val=\"single\" w:sz=\"4\" w:space=\"6\" w:color=\"D8DDD5\"/>"
                    };
                    self.body.push_str(&format!(
                        "<w:p><w:pPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F4F5F1\"/>\
                         <w:pBdr><w:top w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"D8DDD5\"/>\
                         <w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"D8DDD5\"/>\
                         {}\
                         <w:right w:val=\"single\" w:sz=\"4\" w:space=\"6\" w:color=\"D8DDD5\"/></w:pBdr>\
                         <w:spacing w:before=\"80\" w:after=\"120\" w:line=\"260\" w:lineRule=\"auto\"/></w:pPr>{}</w:p>",
                        left_bdr, code_runs
                    ));
                    code_buf.clear();
                    code_lang.clear();
                }
                Event::Start(Tag::List(start_num)) => {
                    list_stack.push(start_num);
                }
                Event::End(TagEnd::List(_)) => {
                    list_stack.pop();
                }
                Event::Start(Tag::Item) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    let indent = "  ".repeat(list_stack.len().saturating_sub(1));
                    let bullet = if let Some(slot) = list_stack.last_mut() {
                        match slot {
                            Some(n) => {
                                let cur = *n;
                                *n += 1;
                                format!("{}{}. ", indent, cur)
                            }
                            None => format!("{}• ", indent),
                        }
                    } else {
                        "• ".to_string()
                    };
                    pending_list_prefix = Some(bullet);
                    para_open = true;
                }
                Event::End(TagEnd::Item) => {
                    if let Some(prefix) = pending_list_prefix.take() {
                        para_runs.insert_str(0, &run_xml_styled(&prefix, RunStyle::default()));
                    }
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                }
                Event::TaskListMarker(checked) => {
                    let is_unordered = list_stack.last().map(|s| s.is_none()).unwrap_or(false);
                    if is_unordered && quote_depth == 0 {
                        let indent = "  ".repeat(list_stack.len().saturating_sub(1));
                        pending_list_prefix = None;
                        let sym = if checked { "☑ " } else { "☐ " };
                        para_runs.push_str(&run_xml_styled(
                            &format!("{}{}", indent, sym),
                            RunStyle::default(),
                        ));
                    } else {
                        let raw_marker = if checked { "[x] " } else { "[ ] " };
                        if let Some(prefix) = pending_list_prefix.take() {
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                        para_runs.push_str(&run_xml_styled(raw_marker, RunStyle::default()));
                    }
                }
                Event::Start(Tag::Strong) => bold = true,
                Event::End(TagEnd::Strong) => bold = false,
                Event::Start(Tag::Emphasis) => italic = true,
                Event::End(TagEnd::Emphasis) => italic = false,
                Event::Start(Tag::Strikethrough) => strike = true,
                Event::End(TagEnd::Strikethrough) => strike = false,
                Event::Start(Tag::Link { dest_url, .. }) => {
                    if !in_table_cell && !para_open {
                        para_open = true;
                    }
                    if !in_table_cell {
                        if let Some(prefix) = pending_list_prefix.take() {
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                    }
                    link_runs_buf.clear();
                    if is_safe_external_link(&dest_url) {
                        active_link_rid = Some(self.register_external_link(&dest_url));
                    } else {
                        active_link_rid = Some(String::new()); // Non-external link: unwrap as plain styled runs
                    }
                }
                Event::End(TagEnd::Link) => {
                    let runs = std::mem::take(&mut link_runs_buf);
                    if let Some(rid) = active_link_rid.take() {
                        let wrapped = if rid.is_empty() {
                            runs
                        } else {
                            format!("<w:hyperlink r:id=\"{}\">{}</w:hyperlink>", rid, runs)
                        };
                        if in_table_cell {
                            current_cell_runs.push_str(&wrapped);
                        } else {
                            if !para_open {
                                para_open = true;
                            }
                            para_runs.push_str(&wrapped);
                        }
                    }
                }
                Event::Start(Tag::Table(aligns)) => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    table_rows.clear();
                    table_has_media = false;
                    table_alignments = aligns;
                }
                Event::End(TagEnd::Table) => {
                    if !table_rows.is_empty() {
                        let plain_matrix: Vec<Vec<String>> =
                            table_rows.iter().map(|(_, _, txt)| txt.clone()).collect();
                        let (total_w, maybe_grid) =
                            compute_table_dxa_grid(&plain_matrix, table_has_media);
                        let layout_xml = if maybe_grid.is_some() {
                            "<w:tblLayout w:type=\"fixed\"/>"
                        } else {
                            "<w:tblLayout w:type=\"autofit\"/>"
                        };
                        let grid_xml = if let Some(ref cols) = maybe_grid {
                            let inner: String = cols
                                .iter()
                                .map(|w| format!("<w:gridCol w:w=\"{}\"/>", w))
                                .collect();
                            format!("<w:tblGrid>{}</w:tblGrid>", inner)
                        } else {
                            String::new()
                        };
                        self.body.push_str(&format!(
                            "<w:tbl><w:tblPr><w:tblW w:w=\"{}\" w:type=\"dxa\"/>{}\
                             <w:tblBorders>\
                             <w:top w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                             <w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                             <w:left w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                             <w:right w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                             <w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"DCE0DA\"/>\
                             <w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"DCE0DA\"/>\
                             </w:tblBorders></w:tblPr>{}",
                            total_w, layout_xml, grid_xml
                        ));
                        for (is_head, cells, _) in &table_rows {
                            self.body.push_str("<w:tr>");
                            if *is_head {
                                self.body.push_str("<w:trPr><w:tblHeader/></w:trPr>");
                            }
                            for (ci, cell_xml) in cells.iter().enumerate() {
                                let jc = match table_alignments.get(ci) {
                                    Some(Alignment::Center) => "<w:jc w:val=\"center\"/>",
                                    Some(Alignment::Right) => "<w:jc w:val=\"right\"/>",
                                    _ => "",
                                };
                                let shd = if *is_head {
                                    "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"EDF1EA\"/>"
                                } else if in_callout {
                                    "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FFF8E7\"/>"
                                } else {
                                    ""
                                };
                                let tcw = maybe_grid
                                    .as_ref()
                                    .and_then(|g| g.get(ci))
                                    .map(|w| format!("<w:tcW w:w=\"{}\" w:type=\"dxa\"/>", w))
                                    .unwrap_or_default();
                                self.body.push_str(&format!(
                                    "<w:tc><w:tcPr>{}{}<w:tcMar><w:top w:w=\"80\" w:type=\"dxa\"/><w:bottom w:w=\"80\" w:type=\"dxa\"/><w:left w:w=\"120\" w:type=\"dxa\"/><w:right w:w=\"120\" w:type=\"dxa\"/></w:tcMar></w:tcPr>\
                                     <w:p><w:pPr>{}</w:pPr>{}</w:p></w:tc>",
                                    tcw, shd, jc, cell_xml
                                ));
                            }
                            self.body.push_str("</w:tr>");
                        }
                        self.body.push_str("</w:tbl><w:p/>");
                    }
                }
                Event::Start(Tag::TableHead) => {
                    in_table_head = true;
                    current_row_xml.clear();
                    current_row_text.clear();
                }
                Event::End(TagEnd::TableHead) => {
                    if !current_row_xml.is_empty() {
                        table_rows.push((
                            true,
                            std::mem::take(&mut current_row_xml),
                            std::mem::take(&mut current_row_text),
                        ));
                    }
                    in_table_head = false;
                }
                Event::Start(Tag::TableRow) => {
                    current_row_xml.clear();
                    current_row_text.clear();
                }
                Event::End(TagEnd::TableRow) => {
                    table_rows.push((
                        in_table_head,
                        std::mem::take(&mut current_row_xml),
                        std::mem::take(&mut current_row_text),
                    ));
                }
                Event::Start(Tag::TableCell) => {
                    in_table_cell = true;
                    current_cell_runs.clear();
                    current_cell_plain.clear();
                }
                Event::End(TagEnd::TableCell) => {
                    in_table_cell = false;
                    current_row_xml.push(std::mem::take(&mut current_cell_runs));
                    current_row_text.push(std::mem::take(&mut current_cell_plain));
                }
                Event::Start(Tag::Image { dest_url, .. }) => {
                    in_image = true;
                    image_alt_buf.clear();
                    current_image_embedded = false;
                    if let Some(idx) = self.resolve_and_embed_image(&dest_url) {
                        current_image_embedded = true;
                        if in_table_cell {
                            table_has_media = true;
                        } else if let Some(prefix) = pending_list_prefix.take() {
                            if !para_open {
                                para_open = true;
                            }
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                        let draw = image_drawing_xml(&self.images[idx], self.next_doc_pr);
                        self.next_doc_pr += 1;
                        push_target(
                            &draw,
                            in_table_cell,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                }
                Event::End(TagEnd::Image) => {
                    in_image = false;
                    // Preserve grey italic [Alt] fallback when image is missing, unsaved, or remote!
                    if !current_image_embedded {
                        if !in_table_cell {
                            if let Some(prefix) = pending_list_prefix.take() {
                                if !para_open {
                                    para_open = true;
                                }
                                para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                            }
                        }
                        let label = if image_alt_buf.trim().is_empty() {
                            "[Image]".to_string()
                        } else {
                            format!("[{}]", image_alt_buf.trim())
                        };
                        if in_table_cell {
                            current_cell_plain.push_str(&label);
                        }
                        let fallback_xml = run_xml_styled(
                            &label,
                            RunStyle {
                                bold: bold || in_table_head,
                                italic: true,
                                strike,
                                color_override: Some("777777"),
                                ..Default::default()
                            },
                        );
                        push_target(
                            &fallback_xml,
                            in_table_cell,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                    image_alt_buf.clear();
                }
                Event::Text(t) => {
                    if in_image {
                        image_alt_buf.push_str(&t);
                    } else if in_code_block {
                        code_buf.push_str(&t);
                    } else {
                        if in_table_cell {
                            current_cell_plain.push_str(&t);
                        } else if let Some(prefix) = pending_list_prefix.take() {
                            if !para_open {
                                para_open = true;
                            }
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                        let is_ext_link = active_link_rid
                            .as_ref()
                            .map(|r| !r.is_empty())
                            .unwrap_or(false);
                        let xml = run_xml_styled(
                            &t,
                            RunStyle {
                                bold: bold || in_table_head,
                                italic,
                                strike,
                                hyperlink: is_ext_link,
                                ..Default::default()
                            },
                        );
                        push_target(
                            &xml,
                            in_table_cell,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                }
                Event::Code(c) => {
                    if in_image {
                        image_alt_buf.push_str(&c);
                    } else {
                        if in_table_cell {
                            current_cell_plain.push_str(&c);
                        } else if let Some(prefix) = pending_list_prefix.take() {
                            if !para_open {
                                para_open = true;
                            }
                            para_runs.push_str(&run_xml_styled(&prefix, RunStyle::default()));
                        }
                        let is_ext_link = active_link_rid
                            .as_ref()
                            .map(|r| !r.is_empty())
                            .unwrap_or(false);
                        let xml = run_xml_styled(
                            &c,
                            RunStyle {
                                bold: bold || in_table_head,
                                italic,
                                strike,
                                code: true,
                                hyperlink: is_ext_link,
                                ..Default::default()
                            },
                        );
                        push_target(
                            &xml,
                            in_table_cell,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                }
                Event::SoftBreak => {
                    let sp = run_xml_styled(" ", RunStyle::default());
                    if in_table_cell {
                        current_cell_plain.push(' ');
                        push_target(
                            &sp,
                            true,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    } else if para_open || active_link_rid.is_some() {
                        push_target(
                            &sp,
                            false,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                }
                Event::HardBreak => {
                    if in_table_cell {
                        current_cell_plain.push(' ');
                        push_target(
                            "<w:r><w:br/></w:r>",
                            true,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    } else if para_open || active_link_rid.is_some() {
                        push_target(
                            "<w:r><w:br/></w:r>",
                            false,
                            &active_link_rid,
                            &mut link_runs_buf,
                            &mut current_cell_runs,
                            &mut para_open,
                            &mut para_runs,
                        );
                    }
                }
                Event::InlineHtml(html) => {
                    let t = html.trim();
                    let is_br = t.eq_ignore_ascii_case("<br>")
                        || t.eq_ignore_ascii_case("<br/>")
                        || (t.len() >= 5
                            && t[..3].eq_ignore_ascii_case("<br")
                            && t.ends_with("/>")
                            && t[3..t.len() - 2].chars().all(|c| c.is_ascii_whitespace()))
                        || (t.len() >= 4
                            && t[..3].eq_ignore_ascii_case("<br")
                            && t.ends_with('>')
                            && t[3..t.len() - 1].chars().all(|c| c.is_ascii_whitespace()));
                    if is_br {
                        if in_table_cell {
                            current_cell_plain.push(' ');
                            push_target(
                                "<w:r><w:br/></w:r>",
                                true,
                                &active_link_rid,
                                &mut link_runs_buf,
                                &mut current_cell_runs,
                                &mut para_open,
                                &mut para_runs,
                            );
                        } else if para_open || active_link_rid.is_some() {
                            push_target(
                                "<w:r><w:br/></w:r>",
                                false,
                                &active_link_rid,
                                &mut link_runs_buf,
                                &mut current_cell_runs,
                                &mut para_open,
                                &mut para_runs,
                            );
                        }
                    }
                }
                Event::Rule => {
                    flush_para(
                        &mut self.body,
                        &mut para_open,
                        &mut para_runs,
                        &mut para_style,
                        quote_depth,
                        in_callout,
                    );
                    self.body.push_str("<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"CFD5CD\"/></w:pBdr></w:pPr></w:p>");
                }
                _ => {}
            }
        }
        flush_para(
            &mut self.body,
            &mut para_open,
            &mut para_runs,
            &mut para_style,
            quote_depth,
            in_callout,
        );
    }
}

/// Convert Markdown text into an editable `.docx` binary (OOXML).
/// Strictly resolves local images via `file_utils::image_path` within `doc_dir`; never fetches remote URLs.
/// Shares proportional table column sizing, `:::callout` blocks, external hyperlinks, and missing-image `[Alt]` fallbacks.
pub fn markdown_to_docx(markdown: &str, doc_dir: Option<&Path>, title: &str) -> Result<Vec<u8>, String> {
    let (segments, ref_defs) = split_callout_segments(markdown);
    let mut ctx = DocxBuildCtx {
        doc_dir,
        body: String::with_capacity(markdown.len() * 2 + 1024),
        images: Vec::new(),
        image_cache: HashMap::new(),
        cached_bytes: 0,
        next_doc_pr: 1,
        links: Vec::new(),
        link_map: HashMap::new(),
    };

    for seg in segments {
        match seg {
            DocSegment::Normal(chunk) => {
                let with_refs = if !ref_defs.is_empty() {
                    format!("{}\n\n{}\n", chunk, ref_defs)
                } else {
                    chunk
                };
                ctx.render_markdown_chunk(&with_refs, false);
            }
            DocSegment::Callout { marker, body } => {
                let head_text = if marker.is_empty() { " " } else { marker.as_str() };
                let head_run = run_xml_styled(
                    head_text,
                    RunStyle {
                        bold: true,
                        ..Default::default()
                    },
                );
                ctx.body.push_str(&format!(
                    "<w:p><w:pPr><w:ind w:left=\"240\"/>\
                     <w:pBdr><w:left w:val=\"single\" w:sz=\"16\" w:space=\"10\" w:color=\"B89035\"/></w:pBdr>\
                     <w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FFF8E7\"/>\
                     <w:spacing w:after=\"100\" w:line=\"300\" w:lineRule=\"auto\"/></w:pPr>{}</w:p>",
                    head_run
                ));
                if !body.trim().is_empty() {
                    let body_with_refs = if !ref_defs.is_empty() {
                        format!("{}\n\n{}\n", body, ref_defs)
                    } else {
                        body
                    };
                    ctx.render_markdown_chunk(&body_with_refs, true);
                }
            }
        }
    }

    if ctx.body.is_empty() {
        ctx.body.push_str("<w:p/>");
    }

    // Deduplicate unused or duplicate XML ids safely and assemble OOXML zip package in memory.
    let mut seen_rids = HashSet::new();
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let opt = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>"#;
        zip.start_file("[Content_Types].xml", opt).map_err(|e| e.to_string())?;
        zip.write_all(content_types.as_bytes()).map_err(|e| e.to_string())?;

        let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>"#;
        zip.start_file("_rels/.rels", opt).map_err(|e| e.to_string())?;
        zip.write_all(root_rels.as_bytes()).map_err(|e| e.to_string())?;

        let core_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>{}</dc:title>
  <dc:creator>MdDoc</dc:creator>
</cp:coreProperties>"#,
            xml_escape(title)
        );
        zip.start_file("docProps/core.xml", opt).map_err(|e| e.to_string())?;
        zip.write_all(core_xml.as_bytes()).map_err(|e| e.to_string())?;

        let mut doc_rels = String::from(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>"#,
        );
        for img in &ctx.images {
            if seen_rids.insert(img.rel_id.clone()) {
                doc_rels.push_str(&format!(
                    "\n  <Relationship Id=\"{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/{}\"/>",
                    img.rel_id, img.file_name
                ));
            }
        }
        for lnk in &ctx.links {
            if seen_rids.insert(lnk.rel_id.clone()) {
                doc_rels.push_str(&format!(
                    "\n  <Relationship Id=\"{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"{}\" TargetMode=\"External\"/>",
                    lnk.rel_id,
                    xml_escape(&lnk.url)
                ));
            }
        }
        doc_rels.push_str("\n</Relationships>");
        zip.start_file("word/_rels/document.xml.rels", opt).map_err(|e| e.to_string())?;
        zip.write_all(doc_rels.as_bytes()).map_err(|e| e.to_string())?;

        let styles_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr>
    <w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/>
    <w:sz w:val="22"/><w:color w:val="242926"/>
  </w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="280" w:after="140"/></w:pPr><w:rPr><w:b/><w:sz w:val="38"/><w:color w:val="1F2721"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1F2721"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="263128"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>"#;
        zip.start_file("word/styles.xml", opt).map_err(|e| e.to_string())?;
        zip.write_all(styles_xml.as_bytes()).map_err(|e| e.to_string())?;

        let document_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
  <w:body>{}<w:sectPr><w:pgSz w:w="{}" w:h="{}"/><w:pgMar w:top="{}" w:right="{}" w:bottom="{}" w:left="{}"/></w:sectPr></w:body>
</w:document>"#,
            ctx.body,
            PAGE_WIDTH_DXA,
            PAGE_HEIGHT_DXA,
            PAGE_MARGIN_DXA,
            PAGE_MARGIN_DXA,
            PAGE_MARGIN_DXA,
            PAGE_MARGIN_DXA
        );
        zip.start_file("word/document.xml", opt).map_err(|e| e.to_string())?;
        zip.write_all(document_xml.as_bytes()).map_err(|e| e.to_string())?;

        for img in &ctx.images {
            zip.start_file(format!("word/media/{}", img.file_name), opt)
                .map_err(|e| e.to_string())?;
            zip.write_all(&img.png_bytes).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }
    Ok(cursor.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unpack_docx(bytes: Vec<u8>) -> (String, String) {
        assert_eq!(&bytes[0..2], b"PK");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut doc_xml = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut doc_xml).unwrap();
        let mut rels_xml = String::new();
        std::io::Read::read_to_string(
            &mut archive.by_name("word/_rels/document.xml.rels").unwrap(),
            &mut rels_xml,
        )
        .unwrap();
        (doc_xml, rels_xml)
    }

    #[test]
    fn generates_valid_docx_zip_with_chinese_and_tasks() {
        let md = "# 工程文档\n\n**加粗** 与 *斜体*\n\n- [x] 已完成\n- [ ] 待办\n\n1. [x] 有序列表不误转复选框\n\n| 短列 | 这是一列包含较多中文说明文字的宽列 |\n|---|---|\n| A | 详细参数与状态定义说明 |\n";
        let (doc_xml, _) = unpack_docx(markdown_to_docx(md, None, "工程文档").unwrap());
        assert!(doc_xml.contains("工程文档"));
        assert!(doc_xml.contains("☑ "));
        assert!(doc_xml.contains("☐ "));
        assert!(doc_xml.contains("[x] "));
        assert!(doc_xml.contains("Microsoft YaHei"));
        assert!(doc_xml.contains("<w:tblGrid>"));
        assert!(doc_xml.contains("<w:tblLayout w:type=\"fixed\"/>"));
    }

    #[test]
    fn supports_callout_forward_refs_external_links_and_missing_image_alt_fallback() {
        let md = "[0]: Off state description\n\n:::callout ❗ 重要提示\n访问 [官方文档][later] 或 [多行引用][multi] 或 [危险链接](javascript:alert(1))。\n\n![缺失架构图](missing.png)\n![远程图](https://example.com/r.png)\n:::\n\n正文段落含非法控制字符\u{FFFE}\u{FFFF}\n\n[later]: https://example.com/docs\n[multi]:\n  https://example.com/multiline\n";
        let (doc_xml, rels_xml) = unpack_docx(markdown_to_docx(md, None, "测试").unwrap());
        assert!(!doc_xml.contains(":::callout"), "callout fences must not leak raw syntax");
        assert!(doc_xml.contains("❗ 重要提示"));
        assert!(doc_xml.contains("FFF8E7"), "callout amber shading must be applied");
        assert!(doc_xml.contains("B89035"), "callout left border must be applied");
        assert!(doc_xml.contains("<w:hyperlink r:id=\"rIdLink1\">"));
        assert!(rels_xml.contains("Target=\"https://example.com/docs\" TargetMode=\"External\""));
        assert!(rels_xml.contains("Target=\"https://example.com/multiline\" TargetMode=\"External\""));
        assert!(!rels_xml.contains("javascript:"), "unsafe javascript URI must never enter rels");
        assert!(doc_xml.contains("[缺失架构图]"), "missing image alt text must be preserved");
        assert!(doc_xml.contains("[远程图]"), "remote image alt text must be preserved offline");
        assert_eq!(
            doc_xml.matches("Off state description").count(),
            1,
            "non-reference [0]: paragraph must never be duplicated across callout/normal segments"
        );
        assert!(!doc_xml.contains('\u{FFFE}') && !doc_xml.contains('\u{FFFF}'));
    }
}
