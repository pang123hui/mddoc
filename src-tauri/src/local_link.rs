use crate::file_utils::{
    file_link_count, inside, is_reserved_windows_name, is_windows_drive_path, path_eq_ci,
    strip_verbatim,
};
use percent_encoding::percent_decode_str;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_LINK: usize = 4096;
const MAX_DEPTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LocalLinkKind {
    Markdown,
    Html,
}

#[derive(Debug, Clone)]
pub struct ResolvedLocalLink {
    pub target: PathBuf,
    pub kind: LocalLinkKind,
}

fn bad() -> String {
    "仅支持当前 Git 工作区内的相对 Markdown / HTML 文件链接。".to_string()
}

fn blocked() -> String {
    "链接目标越出 Git 工作区，或经过不受支持的路径。".to_string()
}

fn relative_parts(href: &str) -> Result<Vec<String>, String> {
    if href.is_empty()
        || href.len() > MAX_LINK
        || href.contains(['\\', ':', '?', '#'])
    {
        return Err(bad());
    }
    let encoded: Vec<&str> = href.split('/').collect();
    if encoded.len() > MAX_DEPTH {
        return Err(bad());
    }
    let mut parts = Vec::with_capacity(encoded.len());
    for raw in encoded {
        let name = percent_decode_str(raw)
            .decode_utf8()
            .map_err(|_| bad())?
            .into_owned();
        if name == "." || name == ".." {
            parts.push(name);
            continue;
        }
        if name.is_empty()
            || name.ends_with([' ', '.'])
            || name.eq_ignore_ascii_case(".git")
            || is_reserved_windows_name(&name)
            || name.chars().any(|c| {
                matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
                    || c <= '\u{001f}'
                    || ('\u{007f}'..='\u{009f}').contains(&c)
            })
        {
            return Err(bad());
        }
        parts.push(name);
    }
    Ok(parts)
}

fn find_git_root(source: &Path) -> Result<PathBuf, String> {
    let mut dir = source
        .parent()
        .ok_or_else(|| "找不到当前文档所属的 Git 工作区，未打开本地链接。".to_string())?
        .to_path_buf();
    for _ in 0..MAX_DEPTH {
        let marker = dir.join(".git");
        if let Ok(meta) = fs::symlink_metadata(&marker) {
            if meta.file_type().is_symlink() || !(meta.is_dir() || meta.is_file()) {
                return Err(blocked());
            }
            return Ok(dir);
        }
        match dir.parent() {
            Some(p) if p != dir => dir = p.to_path_buf(),
            _ => break,
        }
    }
    Err("找不到当前文档所属的 Git 工作区，未打开本地链接。".to_string())
}

pub fn resolve_local_link(source: Option<&str>, href: &str) -> Result<ResolvedLocalLink, String> {
    let parts = relative_parts(href)?;
    let last = parts.last().ok_or_else(bad)?;
    let ext = Path::new(last)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let kind = match ext.as_str() {
        "md" | "markdown" | "mdown" => LocalLinkKind::Markdown,
        "html" | "htm" => LocalLinkKind::Html,
        _ => return Err(bad()),
    };

    let src_str = source.ok_or_else(|| "请先打开 Git 工作区中的本地 Markdown 文档。".to_string())?;
    let src_path = Path::new(src_str);
    if !is_windows_drive_path(src_path) {
        return Err("请先打开 Git 工作区中的本地 Markdown 文档。".to_string());
    }
    let src_meta = fs::symlink_metadata(src_path).map_err(|_| blocked())?;
    if !src_meta.is_file() || src_meta.file_type().is_symlink() {
        return Err(blocked());
    }
    let real_source = strip_verbatim(&fs::canonicalize(src_path).map_err(|_| blocked())?);
    if !path_eq_ci(src_path, &real_source) {
        return Err(blocked());
    }

    let root = find_git_root(&real_source)?;
    let rel_parent = real_source
        .parent()
        .and_then(|p| p.strip_prefix(&root).ok())
        .ok_or_else(blocked)?;
    let mut names: Vec<String> = rel_parent
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();

    for part in &parts {
        if part == "." {
            continue;
        }
        if part == ".." {
            if names.is_empty() {
                return Err(blocked());
            }
            names.pop();
        } else {
            names.push(part.clone());
        }
    }
    if names.iter().any(|n| n.eq_ignore_ascii_case(".git")) {
        return Err(blocked());
    }

    let mut target = root.clone();
    for (idx, name) in names.iter().enumerate() {
        target.push(name);
        let item = fs::symlink_metadata(&target)
            .map_err(|_| "找不到链接目标，请检查相对路径。".to_string())?;
        if item.file_type().is_symlink() {
            return Err(blocked());
        }
        if idx + 1 == names.len() {
            if !item.is_file() || file_link_count(&target).unwrap_or(2) != 1 {
                return Err(blocked());
            }
        } else if !item.is_dir() || target.join(".git").exists() {
            return Err(blocked());
        }
    }

    let real_target = strip_verbatim(&fs::canonicalize(&target).map_err(|_| blocked())?);
    if !inside(&root, &real_target) || !path_eq_ci(&target, &real_target) {
        return Err(blocked());
    }
    let real_ext = real_target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if real_ext != ext {
        return Err(blocked());
    }
    Ok(ResolvedLocalLink {
        target: real_target,
        kind,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn resolves_workspace_links_and_blocks_escape_and_git() {
        let root = std::env::temp_dir().join(format!("mddoc_ll_{}", Uuid::new_v4()));
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::create_dir_all(root.join("docs")).unwrap();
        let src = root.join("docs").join("a.md");
        let dst_md = root.join("b.md");
        let dst_html = root.join("docs").join("report.html");
        fs::write(&src, "# A").unwrap();
        fs::write(&dst_md, "# B").unwrap();
        fs::write(&dst_html, "<html></html>").unwrap();

        let r1 = resolve_local_link(Some(src.to_str().unwrap()), "../b.md").unwrap();
        assert_eq!(r1.kind, LocalLinkKind::Markdown);
        let r2 = resolve_local_link(Some(src.to_str().unwrap()), "report.html").unwrap();
        assert_eq!(r2.kind, LocalLinkKind::Html);

        assert!(resolve_local_link(Some(src.to_str().unwrap()), "../../outside.md").is_err());
        assert!(resolve_local_link(Some(src.to_str().unwrap()), "../.git/config.md").is_err());
        assert!(resolve_local_link(Some(src.to_str().unwrap()), "CON.md").is_err());
        assert!(resolve_local_link(Some(src.to_str().unwrap()), "script.exe").is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
