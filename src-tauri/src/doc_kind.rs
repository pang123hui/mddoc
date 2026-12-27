use std::path::Path;

pub const RAW_KINDS: &[&str] = &["txt", "c", "h", "json"];

pub fn is_raw_text(kind: &str) -> bool {
    RAW_KINDS.contains(&kind)
}

pub fn document_extension(kind: &str) -> &'static str {
    match kind {
        "txt" => ".txt",
        "c" => ".c",
        "h" => ".h",
        "json" => ".json",
        _ => ".md",
    }
}

pub fn document_kind(file: &str) -> Result<&'static str, String> {
    let ext = Path::new(file)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "txt" => Ok("txt"),
        "c" => Ok("c"),
        "h" => Ok("h"),
        "json" => Ok("json"),
        "md" | "markdown" | "mdown" => Ok("markdown"),
        _ => Err("仅支持 UTF-8 Markdown、TXT、C、H 和 JSON 文档。".to_string()),
    }
}

pub fn detect_eol_policy(text: &str) -> &'static str {
    let bytes = text.as_bytes();
    let mut policy: Option<&'static str> = None;
    let mut i = 0;
    while i < bytes.len() {
        let next = if bytes[i] == b'\r' {
            if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                i += 2;
                "crlf"
            } else {
                i += 1;
                "cr"
            }
        } else if bytes[i] == b'\n' {
            i += 1;
            "lf"
        } else {
            i += 1;
            continue;
        };
        if let Some(prev) = policy {
            if prev != next {
                return "mixed";
            }
        } else {
            policy = Some(next);
        }
    }
    policy.unwrap_or("none")
}

#[derive(Debug, Clone)]
pub struct TextCapabilities {
    pub kind: String,
    pub extension: String,
    pub eol_policy: String,
    pub read_only: bool,
    pub read_only_reason: String,
}

pub fn text_capabilities(
    text: &str,
    kind: &str,
    policy_override: Option<&str>,
    force_read_only: bool,
) -> TextCapabilities {
    let actual = detect_eol_policy(text);
    let policy = policy_override.unwrap_or(actual);
    let raw = is_raw_text(kind);
    let has_mixed_or_cr = matches!(policy, "mixed" | "cr") || matches!(actual, "mixed" | "cr");
    let read_only = raw && (force_read_only || has_mixed_or_cr);
    let read_only_reason = if !read_only {
        String::new()
    } else if force_read_only && !matches!(actual, "mixed" | "cr") {
        "此原文恢复草稿为只读，可另存为以保留草稿的原始字节。".to_string()
    } else {
        "此原文含混合换行或独立 CR，为保留原始字节已设为只读；仍可查找、复制、保存或另存为。".to_string()
    };
    TextCapabilities {
        kind: kind.to_string(),
        extension: document_extension(kind).to_string(),
        eol_policy: policy.to_string(),
        read_only,
        read_only_reason,
    }
}

pub fn validate_text_scalars(text: &str, editable: bool) -> Result<(), String> {
    if editable && text.as_bytes().contains(&0) {
        return Err("原文编辑内容不能包含 NUL 字符。".to_string());
    }
    // Rust &str is guaranteed valid UTF-8 (no lone UTF-16 surrogates possible).
    Ok(())
}

pub fn encode_text_document(
    text: &str,
    read_only: bool,
    dirty: bool,
    bom: bool,
    eol_policy: &str,
) -> Result<Vec<u8>, String> {
    validate_text_scalars(text, !read_only)?;
    let normalized = if read_only || !dirty {
        text.to_string()
    } else {
        let lf = text.replace("\r\n", "\n");
        if eol_policy == "crlf" {
            lf.replace('\n', "\r\n")
        } else {
            lf
        }
    };
    let mut out = Vec::with_capacity(normalized.len() + if bom { 3 } else { 0 });
    if bom {
        out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    out.extend_from_slice(normalized.as_bytes());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eol_policy_and_readonly() {
        assert_eq!(detect_eol_policy("abc"), "none");
        assert_eq!(detect_eol_policy("a\nb\n"), "lf");
        assert_eq!(detect_eol_policy("a\r\nb\r\n"), "crlf");
        assert_eq!(detect_eol_policy("a\rb\r"), "cr");
        assert_eq!(detect_eol_policy("a\r\nb\n"), "mixed");

        let cap = text_capabilities("a\r\nb\n", "txt", None, false);
        assert!(cap.read_only);
        assert_eq!(cap.eol_policy, "mixed");

        let md_cap = text_capabilities("a\r\nb\n", "markdown", None, false);
        assert!(!md_cap.read_only);
    }

    #[test]
    fn raw_encoding_preserves_bom_and_eol() {
        let bytes = encode_text_document("a\nb\n", false, true, true, "crlf").unwrap();
        assert_eq!(bytes, b"\xef\xbb\xbfa\r\nb\r\n");
        let ro_bytes = encode_text_document("a\rb\r\nc\n", true, false, true, "mixed").unwrap();
        assert_eq!(ro_bytes, b"\xef\xbb\xbfa\rb\r\nc\n");
    }
}
