use crate::doc_kind::{is_raw_text, validate_text_scalars};
use crate::file_utils::MAX_DOCUMENT;

pub const MAX_TABS: usize = 20;
pub const MAX_SESSION: usize = 48 * 1024 * 1024;

pub struct CapacityDoc<'a> {
    pub kind: &'a str,
    pub read_only: bool,
    pub bom: bool,
    pub eol: &'a str,
    pub eol_policy: &'a str,
}

pub fn validate_planned_edit(
    doc: &CapacityDoc<'_>,
    text: &str,
    other_bytes: usize,
) -> Result<(usize, usize), String> {
    if doc.read_only {
        return Err("此文档为只读，未执行替换。".to_string());
    }
    let text_bytes = text.len();
    if text_bytes > MAX_DOCUMENT {
        return Err("替换后文档超过 12 MiB，未执行替换。请缩小替换范围或内容。".to_string());
    }
    let raw = is_raw_text(doc.kind);
    if raw {
        validate_text_scalars(text, true)?;
        if text.contains('\r') {
            return Err("原文替换内容必须使用 LF 换行，未执行替换。".to_string());
        }
    }
    let crlf = if raw {
        doc.eol_policy == "crlf"
    } else {
        doc.eol == "\r\n"
    };
    let mut encoded_bytes = text_bytes as isize + if doc.bom { 3 } else { 0 };
    let bytes = text.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'\n' {
            let add: isize = if crlf { 1 } else { 0 };
            let sub: isize = if i > 0 && bytes[i - 1] == b'\r' { 1 } else { 0 };
            encoded_bytes += add - sub;
        }
    }
    let encoded_bytes = encoded_bytes.max(0) as usize;
    if encoded_bytes > MAX_DOCUMENT {
        return Err("替换后文件含换行和编码标记超过 12 MiB，未执行替换。".to_string());
    }
    let effective = text_bytes.max(encoded_bytes.saturating_sub(if doc.bom { 3 } else { 0 }));
    if other_bytes + effective > MAX_SESSION {
        return Err("替换后打开文档总量超过 48 MiB，未执行替换。请先关闭其他文档。".to_string());
    }
    Ok((text_bytes, encoded_bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_bom_and_crlf_budget() {
        let doc = CapacityDoc {
            kind: "txt",
            read_only: false,
            bom: true,
            eol: "\r\n",
            eol_policy: "crlf",
        };
        let exact = "x".repeat(MAX_DOCUMENT - 3);
        assert!(validate_planned_edit(&doc, &exact, 0).is_ok());
        let over = format!("{}\n", exact);
        assert!(validate_planned_edit(&doc, &over, 0).is_err());
    }
}
