use crate::file_utils::{
    encode_document, file_link_count, image_path, inside, is_reserved_windows_name, is_unc_path,
    sha256_hex, strip_verbatim, MAX_DOCUMENT, MAX_IMAGE,
};
use percent_encoding::{percent_decode_str, utf8_percent_encode, NON_ALPHANUMERIC};
use pulldown_cmark::{Event, Options, Parser, Tag};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const MAX_IMAGES: usize = 256;
const MAX_TOTAL: usize = 128 * 1024 * 1024;

#[derive(Debug)]
pub struct CopyImageItem {
    pub relative: PathBuf,
    pub bytes: Vec<u8>,
}

#[derive(Debug)]
pub struct CopyPlan {
    pub root: Option<PathBuf>,
    pub name: String,
    pub markdown: Vec<u8>,
    pub images: Vec<CopyImageItem>,
    pub remote_count: usize,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    pub directory: String,
    pub document_path: String,
    pub image_count: usize,
    pub remote_count: usize,
}

fn clean_url_input(value: &str) -> String {
    value
        .trim_matches(|c: char| (c as u32) <= 0x20)
        .replace(['\t', '\r', '\n'], "")
}

/// Strip HTML comments and raw-text/ignored elements before scanning `<img src=...>`.
fn strip_ignored_html(html: &str) -> String {
    let mut s = html.to_string();
    // Remove HTML comments
    while let Some(start) = s.find("<!--") {
        let end = s[start + 4..]
            .find("-->")
            .map(|e| start + 4 + e + 3)
            .unwrap_or(s.len());
        s.replace_range(start..end, " ");
    }
    for tag in ["script", "style", "textarea", "pre", "code", "iframe", "object", "template", "noscript"] {
        let open_pat = format!("<{}", tag);
        let close_pat = format!("</{}", tag);
        let mut search_from = 0usize;
        while search_from < s.len() {
            let lower = s.to_ascii_lowercase();
            let Some(rel) = lower[search_from..].find(&open_pat) else { break };
            let start = search_from + rel;
            let after_name = start + open_pat.len();
            if after_name < lower.len() {
                let ch = lower.as_bytes()[after_name];
                if ch.is_ascii_alphanumeric() || ch == b'-' {
                    search_from = after_name;
                    continue;
                }
            }
            let end = lower[after_name..]
                .find(&close_pat)
                .and_then(|rel_end| {
                    let close_start = after_name + rel_end;
                    lower[close_start..].find('>').map(|gt| close_start + gt + 1)
                })
                .unwrap_or(s.len());
            s.replace_range(start..end, " ");
            search_from = start + 1;
        }
    }
    s
}

fn parse_img_attrs(tag: &str) -> (Option<String>, bool) {
    let bytes = tag.as_bytes();
    let mut i = 0;
    let mut src_val = None;
    let mut has_srcset = false;
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        let name_start = i;
        while i < bytes.len()
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'>'
            && bytes[i] != b'/'
        {
            i += 1;
        }
        let name = tag[name_start..i].to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut val = String::new();
        if i < bytes.len() && bytes[i] == b'=' {
            i += 1;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
                let quote = bytes[i];
                i += 1;
                let vstart = i;
                while i < bytes.len() && bytes[i] != quote {
                    i += 1;
                }
                val = tag[vstart..i].to_string();
                if i < bytes.len() {
                    i += 1;
                }
            } else {
                let vstart = i;
                while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
                    i += 1;
                }
                val = tag[vstart..i].to_string();
            }
        }
        if name == "srcset" {
            has_srcset = true;
        } else if name == "src" && src_val.is_none() {
            src_val = Some(val);
        }
    }
    (src_val, has_srcset)
}

fn extract_img_srcs_from_html(html: &str, out: &mut Vec<String>) -> Result<(), String> {
    let cleaned = strip_ignored_html(html);
    let lower = cleaned.to_ascii_lowercase();
    if lower.contains("<picture") || lower.contains("<source") {
        return Err("暂不支持复制 picture、source 或 srcset 图片引用，请改用 Markdown 图片或 HTML img[src]。".to_string());
    }
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<img") {
        let start = pos + rel + 4;
        if start < lower.len() && lower.as_bytes()[start].is_ascii_alphanumeric() {
            pos = start;
            continue;
        }
        let end = cleaned[start..].find('>').map(|e| start + e).unwrap_or(cleaned.len());
        let tag = &cleaned[start..end];
        let (src, has_srcset) = parse_img_attrs(tag);
        if has_srcset {
            return Err("暂不支持复制 picture、source 或 srcset 图片引用，请改用 Markdown 图片或 HTML img[src]。".to_string());
        }
        if let Some(s) = src {
            out.push(s);
        }
        pos = (end + 1).min(cleaned.len());
    }
    Ok(())
}

fn image_references(text: &str) -> Result<(Vec<String>, usize), String> {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);

    let mut refs = Vec::new();
    let mut remote = HashSet::new();
    let mut add = |raw: &str| -> Result<(), String> {
        let v = clean_url_input(raw);
        if v.is_empty() {
            return Ok(());
        }
        let low = v.to_ascii_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") || low.starts_with("//") {
            remote.insert(v);
            return Ok(());
        }
        if low.starts_with("data:image/") {
            return Ok(());
        }
        refs.push(v);
        if refs.len() > 10_000 {
            return Err("图片引用超过 10000 处，请拆分文档后重试。".to_string());
        }
        Ok(())
    };

    let mut html_buf = String::new();
    let flush_html = |buf: &mut String, add_fn: &mut dyn FnMut(&str) -> Result<(), String>| -> Result<(), String> {
        if buf.is_empty() {
            return Ok(());
        }
        let mut found = Vec::new();
        extract_img_srcs_from_html(buf, &mut found)?;
        buf.clear();
        for src in found {
            add_fn(&src)?;
        }
        Ok(())
    };

    for event in Parser::new_ext(text, opts) {
        match event {
            Event::Start(Tag::Image { dest_url, .. }) => {
                flush_html(&mut html_buf, &mut add)?;
                add(&dest_url)?;
            }
            Event::Html(html) | Event::InlineHtml(html) => {
                html_buf.push_str(&html);
            }
            Event::Text(_) | Event::SoftBreak | Event::HardBreak if !html_buf.is_empty() => {
                html_buf.push(' ');
            }
            _ => {
                flush_html(&mut html_buf, &mut add)?;
            }
        }
    }
    flush_html(&mut html_buf, &mut add)?;
    Ok((refs, remote.len()))
}

fn relative_image(src: &str) -> Result<PathBuf, String> {
    let cleaned = clean_url_input(src);
    let raw = cleaned.split(['?', '#']).next().unwrap_or("");
    let decoded = percent_decode_str(raw)
        .decode_utf8()
        .map_err(|_| "图片路径含有无效的 URL 编码。".to_string())?
        .into_owned();
    if decoded.is_empty()
        || decoded.starts_with(['/', '\\'])
        || decoded
            .chars()
            .any(|c| (c as u32) <= 0x1f || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err("仅允许文档目录内的相对图片路径。".to_string());
    }
    let mut rel = PathBuf::new();
    for p in decoded.split(['/', '\\']) {
        if p.is_empty() || p == ".." {
            return Err("图片路径含有不安全的目录或 Windows 文件名。".to_string());
        }
        if p == "." {
            continue;
        }
        if p.ends_with(['.', ' ']) || is_reserved_windows_name(p) {
            return Err("图片路径含有不安全的目录或 Windows 文件名。".to_string());
        }
        rel.push(p);
    }
    if rel.as_os_str().is_empty() {
        return Err("仅允许文档目录内的相对图片路径。".to_string());
    }
    Ok(rel)
}

fn verify_regular_tree(root: &Path, rel: &Path) -> Result<(), String> {
    let mut cur = root.to_path_buf();
    let comps: Vec<_> = rel.components().collect();
    for (i, c) in comps.iter().enumerate() {
        cur.push(c.as_os_str());
        let meta = fs::symlink_metadata(&cur)
            .map_err(|_| "图片或所在文件夹不存在".to_string())?;
        if meta.file_type().is_symlink() {
            return Err("不能复制符号链接或目录链接图片。".to_string());
        }
        if i + 1 == comps.len() {
            if !meta.is_file() || file_link_count(&cur).unwrap_or(2) != 1 {
                return Err("不能复制硬链接或非常规图片文件。".to_string());
            }
        } else if !meta.is_dir() {
            return Err("图片的父路径不是文件夹".to_string());
        }
    }
    Ok(())
}

fn read_bounded_stable(file: &Path, limit: usize) -> Result<Vec<u8>, String> {
    let mut f = fs::File::open(file).map_err(|_| "无法读取图片文件。".to_string())?;
    let before = f.metadata().map_err(|_| "无法读取图片属性。".to_string())?;
    if !before.is_file() || before.len() as usize > limit {
        return Err("图片不是普通文件或超过复制大小限制。".to_string());
    }
    let expected = before.len() as usize;
    let mut buf = Vec::with_capacity(expected);
    std::io::Read::by_ref(&mut f)
        .take((limit as u64) + 1)
        .read_to_end(&mut buf)
        .map_err(|_| "读取图片内容失败。".to_string())?;
    let after = f.metadata().map_err(|_| "无法复核图片属性。".to_string())?;
    if buf.len() != expected
        || after.len() != before.len()
        || after.modified().ok() != before.modified().ok()
        || file_link_count(file).unwrap_or(2) != 1
    {
        return Err("图片在复制时发生改变，请重试。".to_string());
    }
    Ok(buf)
}

pub fn prepare_copy(
    doc_path: Option<&str>,
    text: &str,
    bom: bool,
    eol: &str,
) -> Result<CopyPlan, String> {
    if text.len() > MAX_DOCUMENT {
        return Err("文档超过 12 MB。".to_string());
    }
    let (refs, remote_count) = image_references(text)?;
    if !refs.is_empty() && doc_path.is_none() {
        return Err("文档尚未保存，无法确定本地图片位置。请先保存文档。".to_string());
    }
    let root = match doc_path {
        Some(p) => {
            let dir = Path::new(p).parent().ok_or_else(|| "文档目录无效。".to_string())?;
            Some(strip_verbatim(&fs::canonicalize(dir).map_err(|_| "文档目录不存在。".to_string())?))
        }
        None => None,
    };
    let name = doc_path
        .and_then(|p| Path::new(p).file_name())
        .and_then(|n| n.to_str())
        .unwrap_or("未命名.md")
        .to_string();
    let markdown = encode_document(text, bom, eol);
    if markdown.len() > MAX_DOCUMENT {
        return Err("文档超过 12 MB。".to_string());
    }

    let mut images = Vec::new();
    let mut seen: HashMap<String, PathBuf> = HashMap::new();
    let mut total = markdown.len();

    if let Some(ref root_dir) = root {
        for src in refs {
            let rel = relative_image(&src)
                .map_err(|e| format!("无法复制本地图片“{}”：{}。请检查图片引用后重试。", src, e))?;
            let key = rel.to_string_lossy().to_lowercase();
            if let Some(prev) = seen.get(&key) {
                if prev != &rel {
                    return Err("图片引用存在大小写不同的同名路径，请统一路径后再复制。".to_string());
                }
                continue;
            }
            if images.len() >= MAX_IMAGES {
                return Err("每次最多复制 256 张不同的本地图片。".to_string());
            }
            verify_regular_tree(root_dir, &rel)
                .map_err(|e| format!("无法复制本地图片“{}”：{}。请检查图片引用后重试。", src, e))?;
            let encoded_rel = rel
                .components()
                .map(|c| {
                    utf8_percent_encode(&c.as_os_str().to_string_lossy(), NON_ALPHANUMERIC)
                        .to_string()
                })
                .collect::<Vec<_>>()
                .join("/");
            let file = image_path(root_dir, &encoded_rel)
                .map_err(|e| format!("无法复制本地图片“{}”：{}。请检查图片引用后重试。", src, e))?;
            let remaining = MAX_IMAGE.min(MAX_TOTAL.saturating_sub(total));
            let bytes = read_bounded_stable(&file, remaining)
                .map_err(|e| format!("无法复制本地图片“{}”：{}。请检查图片引用后重试。", src, e))?;
            verify_regular_tree(root_dir, &rel)
                .map_err(|e| format!("无法复制本地图片“{}”：{}。请检查图片引用后重试。", src, e))?;
            total += bytes.len();
            seen.insert(key, rel.clone());
            images.push(CopyImageItem { relative: rel, bytes });
        }
    }

    Ok(CopyPlan {
        root,
        name,
        markdown,
        images,
        remote_count,
    })
}

/// Verify that every entry inside `folder` was created by us and matches our exact hashes
/// before sending `folder` to the OS Recycle Bin during rollback.
fn verify_owned_dir(
    folder: &Path,
    expected_dirs: &HashSet<PathBuf>,
    expected_files: &HashMap<PathBuf, String>,
) -> bool {
    let mut stack = vec![folder.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(meta) = fs::symlink_metadata(&dir) else { return false };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return false;
        }
        if dir != folder && !expected_dirs.contains(&dir) {
            return false;
        }
        let Ok(entries) = fs::read_dir(&dir) else { return false };
        for entry in entries {
            let Ok(entry) = entry else { return false };
            let p = entry.path();
            let Ok(m) = fs::symlink_metadata(&p) else { return false };
            if m.file_type().is_symlink() {
                return false;
            }
            if m.is_dir() {
                if !expected_dirs.contains(&p) {
                    return false;
                }
                stack.push(p);
            } else if m.is_file() {
                let Some(expected_hash) = expected_files.get(&p) else {
                    return false;
                };
                let Ok(bytes) = fs::read(&p) else { return false };
                if &sha256_hex(&bytes) != expected_hash {
                    return false;
                }
            } else {
                return false;
            }
        }
    }
    true
}

pub fn write_copy(plan: &CopyPlan, parent_dir: &Path) -> Result<CopyResult, String> {
    if is_unc_path(parent_dir) {
        return Err("不支持将副本直接复制到网络共享路径（UNC）。".to_string());
    }
    let parent_meta = fs::symlink_metadata(parent_dir)
        .map_err(|_| "目标目录不存在。".to_string())?;
    if parent_meta.file_type().is_symlink() || !parent_meta.is_dir() {
        return Err("目标位置不能是符号链接或非目录路径。".to_string());
    }
    let real_parent = strip_verbatim(
        &fs::canonicalize(parent_dir).map_err(|_| "目标目录不存在。".to_string())?,
    );
    if is_unc_path(&real_parent) {
        return Err("不支持将副本直接复制到网络共享路径（UNC）。".to_string());
    }

    let stem = Path::new(&plan.name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("未命名");
    let folder = real_parent.join(format!("{}-副本", stem));

    if let Some(ref src_root) = plan.root {
        if inside(src_root, &folder) || inside(&folder, src_root) {
            return Err("目标副本文件夹不能与原文档目录互相包含，请选择其他目录。".to_string());
        }
    }
    if folder.exists() {
        return Err(format!("目标文件夹已存在：{}", folder.display()));
    }
    fs::create_dir(&folder).map_err(|e| format!("无法创建副本文件夹：{}", e))?;

    let mut owned_dirs: HashSet<PathBuf> = HashSet::new();
    let mut owned_files: HashMap<PathBuf, String> = HashMap::new();

    let write_all = (|| -> Result<PathBuf, String> {
        let doc_target = folder.join(&plan.name);
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&doc_target)
            .map_err(|e| format!("复制未完成：{}", e))?;
        if let Err(e) = f.write_all(&plan.markdown) {
            drop(f);
            let _ = fs::remove_file(&doc_target);
            return Err(format!("复制未完成：{}", e));
        }
        drop(f);
        owned_files.insert(doc_target.clone(), sha256_hex(&plan.markdown));

        for img in &plan.images {
            let target = folder.join(&img.relative);
            if let Some(p) = target.parent() {
                let mut cur = folder.clone();
                if let Ok(rel_p) = p.strip_prefix(&folder) {
                    for comp in rel_p.components() {
                        cur.push(comp.as_os_str());
                        if !cur.exists() {
                            fs::create_dir(&cur).map_err(|e| format!("复制未完成：{}", e))?;
                        }
                        owned_dirs.insert(cur.clone());
                    }
                }
            }
            let mut f = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)
                .map_err(|e| format!("复制未完成：{}", e))?;
            if let Err(e) = f.write_all(&img.bytes) {
                drop(f);
                let _ = fs::remove_file(&target);
                return Err(format!("复制未完成：{}", e));
            }
            drop(f);
            owned_files.insert(target, sha256_hex(&img.bytes));
        }
        Ok(doc_target)
    })();

    match write_all {
        Ok(doc_target) => Ok(CopyResult {
            directory: folder.to_string_lossy().to_string(),
            document_path: doc_target.to_string_lossy().to_string(),
            image_count: plan.images.len(),
            remote_count: plan.remote_count,
        }),
        Err(err) => {
            if verify_owned_dir(&folder, &owned_dirs, &owned_files) {
                if let Err(te) = trash::delete(&folder) {
                    return Err(format!("{}（且回收未完成副本失败：{}）", err, te));
                }
            }
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn copies_markdown_and_referenced_image_only_and_refuses_overwrite() {
        let base = std::env::temp_dir().join(format!("mddoc_cp_{}", Uuid::new_v4()));
        let src = base.join("src");
        let dest = base.join("dest");
        fs::create_dir_all(src.join("assets")).unwrap();
        fs::create_dir_all(&dest).unwrap();
        fs::write(src.join("assets").join("中文 #1.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        fs::write(src.join("assets").join("unused.png"), b"private").unwrap();
        let doc_file = src.join("文档.md");
        let md = "# 标题\n\n![图](assets/%E4%B8%AD%E6%96%87%20%231.png)\n\n`![假](missing.png)`\n<!-- <img src=\"fake.png\"> -->\n<preface>ok</preface><pre><img src=\"pre_fake.png\"></pre>\n<div data-src=\"fake2.png\"></div>\n";
        fs::write(&doc_file, md).unwrap();

        let plan = prepare_copy(Some(doc_file.to_str().unwrap()), md, true, "\r\n").unwrap();
        assert_eq!(plan.images.len(), 1);
        let res = write_copy(&plan, &dest).unwrap();
        assert_eq!(res.image_count, 1);
        assert!(Path::new(&res.directory).join("assets").join("中文 #1.png").exists());
        assert!(!Path::new(&res.directory).join("assets").join("unused.png").exists());
        // Existing folder must be rejected without overwrite
        assert!(write_copy(&plan, &dest).is_err());
        // Copying inside source folder must be rejected
        assert!(write_copy(&plan, &src).is_err());

        let _ = fs::remove_dir_all(&base);
    }
}
