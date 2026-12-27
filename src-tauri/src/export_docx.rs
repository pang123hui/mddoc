use crate::file_utils::image_path;
use image::GenericImageView;
use pulldown_cmark::{Alignment, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const MAX_DOCX_IMAGE_CACHE: usize = 32 * 1024 * 1024;

#[derive(Clone)]
struct EmbeddedImage {
    rel_id: String,
    file_name: String,
    png_bytes: Vec<u8>,
    width_emu: u64,
    height_emu: u64,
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
            // Strip illegal XML 1.0 control chars
            c if (c as u32) < 0x20 && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}

fn run_xml(text: &str, bold: bool, italic: bool, strike: bool, code: bool) -> String {
    let mut rpr = String::from(
        "<w:rFonts w:ascii=\"Microsoft YaHei\" w:hAnsi=\"Microsoft YaHei\" w:eastAsia=\"Microsoft YaHei\"/>",
    );
    if code {
        rpr = String::from(
            "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:eastAsia=\"Microsoft YaHei\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F3EE\"/><w:sz w:val=\"20\"/>",
        );
    }
    if bold {
        rpr.push_str("<w:b/>");
    }
    if italic {
        rpr.push_str("<w:i/>");
    }
    if strike {
        rpr.push_str("<w:strike/>");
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
         <pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm>\
         <a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr>\
         </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
        cx = img.width_emu,
        cy = img.height_emu,
        id = doc_pr_id,
        fname = xml_escape(&img.file_name),
        rid = img.rel_id
    )
}

/// Convert Markdown text into an editable `.docx` binary (OOXML).
/// Strictly resolves local images via `file_utils::image_path` within `doc_dir`; never fetches remote URLs.
/// Math & Mermaid blocks are preserved as readable monospace source blocks (matching MdDoc contract).
pub fn markdown_to_docx(markdown: &str, doc_dir: Option<&Path>, title: &str) -> Result<Vec<u8>, String> {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);

    let mut body = String::with_capacity(markdown.len() * 2 + 1024);
    let mut images: Vec<EmbeddedImage> = Vec::new();
    let mut image_cache: HashMap<String, usize> = HashMap::new();
    let mut cached_bytes = 0usize;
    let mut next_doc_pr = 1usize;

    let mut bold = false;
    let mut italic = false;
    let mut strike = false;
    let mut in_image = false;
    let mut in_code_block = false;
    let mut code_buf = String::new();
    let mut code_lang = String::new();
    let mut in_blockquote = false;
    let mut list_stack: Vec<Option<u64>> = Vec::new();
    let mut pending_list_prefix: Option<String> = None;

    // Table builder state
    let mut table_rows: Vec<(bool, Vec<String>)> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_cell_runs = String::new();
    let mut in_table_head = false;
    let mut in_table_cell = false;
    let mut table_alignments: Vec<Alignment> = Vec::new();

    // Active paragraph state
    let mut para_open = false;
    let mut para_runs = String::new();
    let mut para_style: Option<String> = None;

    let flush_para = |body: &mut String,
                      para_open: &mut bool,
                      para_runs: &mut String,
                      para_style: &mut Option<String>,
                      in_bq: bool| {
        if !*para_open {
            return;
        }
        let mut ppr = String::new();
        if let Some(ref st) = *para_style {
            ppr.push_str(&format!("<w:pStyle w:val=\"{}\"/>", st));
        }
        if in_bq {
            ppr.push_str("<w:ind w:left=\"420\"/><w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"6F956C\"/></w:pBdr>");
        }
        ppr.push_str("<w:spacing w:after=\"120\" w:line=\"300\" w:lineRule=\"auto\"/>");
        body.push_str(&format!("<w:p><w:pPr>{}</w:pPr>{}</w:p>", ppr, para_runs));
        para_runs.clear();
        *para_style = None;
        *para_open = false;
    };

    for event in Parser::new_ext(markdown, opts) {
        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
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
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
            }
            Event::Start(Tag::Paragraph) => {
                if !in_table_cell {
                    flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
                    para_open = true;
                    if let Some(prefix) = pending_list_prefix.take() {
                        para_runs.push_str(&run_xml(&prefix, false, false, false, false));
                    }
                }
            }
            Event::End(TagEnd::Paragraph) => {
                if !in_table_cell {
                    flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
                }
            }
            Event::Start(Tag::BlockQuote(_)) => {
                in_blockquote = true;
            }
            Event::End(TagEnd::BlockQuote(_)) => {
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
                in_blockquote = false;
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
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
                if !code_lang.is_empty() {
                    code_runs.push_str(&run_xml(&format!("[{}]", code_lang.trim()), true, false, false, true));
                    code_runs.push_str("<w:r><w:br/></w:r>");
                }
                let lines: Vec<&str> = code_buf.trim_end_matches('\n').split('\n').collect();
                for (idx, line) in lines.iter().enumerate() {
                    if idx > 0 {
                        code_runs.push_str("<w:r><w:br/></w:r>");
                    }
                    code_runs.push_str(&run_xml(line, false, false, false, true));
                }
                body.push_str(&format!(
                    "<w:p><w:pPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F4F5F1\"/>\
                     <w:pBdr><w:top w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"D8DDD5\"/>\
                     <w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"D8DDD5\"/>\
                     <w:left w:val=\"single\" w:sz=\"4\" w:space=\"6\" w:color=\"D8DDD5\"/>\
                     <w:right w:val=\"single\" w:sz=\"4\" w:space=\"6\" w:color=\"D8DDD5\"/></w:pBdr>\
                     <w:spacing w:before=\"80\" w:after=\"120\" w:line=\"260\" w:lineRule=\"auto\"/></w:pPr>{}</w:p>",
                    code_runs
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
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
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
                    para_runs.insert_str(0, &run_xml(&prefix, false, false, false, false));
                }
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
            }
            Event::TaskListMarker(checked) => {
                let indent = "  ".repeat(list_stack.len().saturating_sub(1));
                pending_list_prefix = None;
                let sym = if checked { "☑ " } else { "☐ " };
                para_runs.push_str(&run_xml(&format!("{}{}", indent, sym), false, false, false, false));
            }
            Event::Start(Tag::Strong) => bold = true,
            Event::End(TagEnd::Strong) => bold = false,
            Event::Start(Tag::Emphasis) => italic = true,
            Event::End(TagEnd::Emphasis) => italic = false,
            Event::Start(Tag::Strikethrough) => strike = true,
            Event::End(TagEnd::Strikethrough) => strike = false,
            Event::Start(Tag::Table(aligns)) => {
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
                table_rows.clear();
                table_alignments = aligns;
            }
            Event::End(TagEnd::Table) => {
                if !table_rows.is_empty() {
                    body.push_str(
                        "<w:tbl><w:tblPr><w:tblW w:w=\"9000\" w:type=\"dxa\"/>\
                         <w:tblBorders>\
                         <w:top w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                         <w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                         <w:left w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                         <w:right w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"CFD5CD\"/>\
                         <w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"DCE0DA\"/>\
                         <w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"DCE0DA\"/>\
                         </w:tblBorders></w:tblPr>",
                    );
                    for (is_head, cells) in &table_rows {
                        body.push_str("<w:tr>");
                        for (ci, cell_xml) in cells.iter().enumerate() {
                            let jc = match table_alignments.get(ci) {
                                Some(Alignment::Center) => "<w:jc w:val=\"center\"/>",
                                Some(Alignment::Right) => "<w:jc w:val=\"right\"/>",
                                _ => "",
                            };
                            let shd = if *is_head {
                                "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"EDF1EA\"/>"
                            } else {
                                ""
                            };
                            body.push_str(&format!(
                                "<w:tc><w:tcPr>{}<w:tcMar><w:top w:w=\"80\" w:type=\"dxa\"/><w:bottom w:w=\"80\" w:type=\"dxa\"/><w:left w:w=\"120\" w:type=\"dxa\"/><w:right w:w=\"120\" w:type=\"dxa\"/></w:tcMar></w:tcPr>\
                                 <w:p><w:pPr>{}</w:pPr>{}</w:p></w:tc>",
                                shd, jc, cell_xml
                            ));
                        }
                        body.push_str("</w:tr>");
                    }
                    body.push_str("</w:tbl><w:p/>");
                }
            }
            Event::Start(Tag::TableHead) => {
                in_table_head = true;
                current_row.clear();
            }
            Event::End(TagEnd::TableHead) => {
                if !current_row.is_empty() {
                    table_rows.push((true, std::mem::take(&mut current_row)));
                }
                in_table_head = false;
            }
            Event::Start(Tag::TableRow) => {
                current_row.clear();
            }
            Event::End(TagEnd::TableRow) => {
                table_rows.push((in_table_head, std::mem::take(&mut current_row)));
            }
            Event::Start(Tag::TableCell) => {
                in_table_cell = true;
                current_cell_runs.clear();
            }
            Event::End(TagEnd::TableCell) => {
                in_table_cell = false;
                current_row.push(std::mem::take(&mut current_cell_runs));
            }
            Event::Start(Tag::Image { dest_url, .. }) => {
                in_image = true;
                if let Some(dir) = doc_dir {
                    if let Ok(resolved) = image_path(dir, &dest_url) {
                        let key = resolved.to_string_lossy().to_lowercase();
                        let idx_opt = if let Some(&existing) = image_cache.get(&key) {
                            Some(existing)
                        } else if cached_bytes < MAX_DOCX_IMAGE_CACHE {
                            if let Ok(raw) = fs::read(&resolved) {
                                if let Ok(img) = image::load_from_memory(&raw) {
                                    let (w, h) = img.dimensions();
                                    let mut png_buf = Cursor::new(Vec::new());
                                    if img.write_to(&mut png_buf, image::ImageFormat::Png).is_ok() {
                                        let png_bytes = png_buf.into_inner();
                                        if cached_bytes + png_bytes.len() <= MAX_DOCX_IMAGE_CACHE {
                                            let max_w_emu: u64 = 5_400_000;
                                            let nat_w = (w as u64).max(1) * 9525;
                                            let nat_h = (h as u64).max(1) * 9525;
                                            let (cx, cy) = if nat_w > max_w_emu {
                                                let ratio = max_w_emu as f64 / nat_w as f64;
                                                (max_w_emu, (nat_h as f64 * ratio) as u64)
                                            } else {
                                                (nat_w, nat_h)
                                            };
                                            let idx = images.len();
                                            let rel_id = format!("rIdImg{}", idx + 1);
                                            let file_name = format!("image{}.png", idx + 1);
                                            cached_bytes += png_bytes.len();
                                            image_cache.insert(key, idx);
                                            images.push(EmbeddedImage {
                                                rel_id,
                                                file_name,
                                                png_bytes,
                                                width_emu: cx,
                                                height_emu: cy,
                                            });
                                            Some(idx)
                                        } else {
                                            None
                                        }
                                    } else {
                                        None
                                    }
                                } else {
                                    None
                                }
                            } else {
                                None
                            }
                        } else {
                            None
                        };
                        if let Some(idx) = idx_opt {
                            let draw = image_drawing_xml(&images[idx], next_doc_pr);
                            next_doc_pr += 1;
                            if in_table_cell {
                                current_cell_runs.push_str(&draw);
                            } else {
                                if !para_open {
                                    para_open = true;
                                }
                                para_runs.push_str(&draw);
                            }
                        }
                    }
                }
            }
            Event::End(TagEnd::Image) => {
                in_image = false;
            }
            Event::Text(t) => {
                if in_image {
                    // Alt text is not duplicated into Word body paragraphs.
                } else if in_code_block {
                    code_buf.push_str(&t);
                } else if in_table_cell {
                    current_cell_runs.push_str(&run_xml(&t, bold || in_table_head, italic, strike, false));
                } else {
                    if !para_open {
                        para_open = true;
                    }
                    if let Some(prefix) = pending_list_prefix.take() {
                        para_runs.push_str(&run_xml(&prefix, false, false, false, false));
                    }
                    para_runs.push_str(&run_xml(&t, bold, italic, strike, false));
                }
            }
            Event::Code(c) => {
                if in_image {
                    // Alt text inline code is not duplicated into Word body paragraphs.
                } else {
                    let xml = run_xml(&c, bold || in_table_head, italic, strike, true);
                    if in_table_cell {
                        current_cell_runs.push_str(&xml);
                    } else {
                        if !para_open {
                            para_open = true;
                        }
                        if let Some(prefix) = pending_list_prefix.take() {
                            para_runs.push_str(&run_xml(&prefix, false, false, false, false));
                        }
                        para_runs.push_str(&xml);
                    }
                }
            }
            Event::SoftBreak => {
                if in_table_cell {
                    current_cell_runs.push_str(&run_xml(" ", false, false, false, false));
                } else if para_open {
                    para_runs.push_str(&run_xml(" ", false, false, false, false));
                }
            }
            Event::HardBreak => {
                if in_table_cell {
                    current_cell_runs.push_str("<w:r><w:br/></w:r>");
                } else if para_open {
                    para_runs.push_str("<w:r><w:br/></w:r>");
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
                        current_cell_runs.push_str("<w:r><w:br/></w:r>");
                    } else if para_open {
                        para_runs.push_str("<w:r><w:br/></w:r>");
                    }
                }
            }
            Event::Rule => {
                flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
                body.push_str("<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"CFD5CD\"/></w:pBdr></w:pPr></w:p>");
            }
            _ => {}
        }
    }
    flush_para(&mut body, &mut para_open, &mut para_runs, &mut para_style, in_blockquote);
    if body.is_empty() {
        body.push_str("<w:p/>");
    }

    // Assemble OOXML zip package in memory.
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
        for img in &images {
            doc_rels.push_str(&format!(
                "\n  <Relationship Id=\"{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/{}\"/>",
                img.rel_id, img.file_name
            ));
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
  <w:body>{}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
</w:document>"#,
            body
        );
        zip.start_file("word/document.xml", opt).map_err(|e| e.to_string())?;
        zip.write_all(document_xml.as_bytes()).map_err(|e| e.to_string())?;

        for img in &images {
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

    #[test]
    fn generates_valid_docx_zip_with_chinese_and_tasks() {
        let md = "# 工程文档\n\n**加粗** 与 *斜体*\n\n- [x] 已完成\n- [ ] 待办\n\n| 列A | 列B |\n|---|---|\n| 中文 | 42 |\n";
        let bytes = markdown_to_docx(md, None, "工程文档").unwrap();
        assert_eq!(&bytes[0..2], b"PK");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut doc_xml = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut doc_xml).unwrap();
        assert!(doc_xml.contains("工程文档"));
        assert!(doc_xml.contains("☑ "));
        assert!(doc_xml.contains("☐ "));
        assert!(doc_xml.contains("Microsoft YaHei"));
    }
}
