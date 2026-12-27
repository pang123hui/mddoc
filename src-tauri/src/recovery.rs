use crate::capacity::{MAX_SESSION, MAX_TABS};
use crate::doc_kind::{
    detect_eol_policy, document_extension, document_kind, is_raw_text, validate_text_scalars,
};
use crate::file_utils::MAX_DOCUMENT;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryDraft {
    pub path: Option<String>,
    pub text: String,
    pub bom: bool,
    pub eol: String,
    pub kind: String,
    pub extension: String,
    pub eol_policy: String,
    pub read_only: bool,
}

#[derive(Debug, Clone)]
pub struct ParsedRecovery {
    pub documents: Vec<RecoveryDraft>,
    pub active: usize,
}

#[derive(Debug, Serialize)]
pub struct RecoveryFilePayload {
    pub version: u8,
    pub active: usize,
    pub documents: Vec<RecoveryDraft>,
    pub time: String,
}

pub fn parse_recovery(json: &str) -> Result<ParsedRecovery, String> {
    let data: Value = serde_json::from_str(json).map_err(|_| "草稿格式无效。".to_string())?;
    let obj = data.as_object().ok_or_else(|| "草稿格式无效。".to_string())?;
    let version = match obj.get("version") {
        None => None,
        Some(v) => {
            let n = v.as_u64().ok_or_else(|| "不支持此恢复草稿版本。".to_string())?;
            if !(1..=4).contains(&n) {
                return Err("不支持此恢复草稿版本。".to_string());
            }
            Some(n as u8)
        }
    };

    let raw_docs: Vec<&Value> = match obj.get("documents") {
        Some(Value::Array(arr)) => arr.iter().collect(),
        _ => vec![&data],
    };
    if raw_docs.len() > MAX_TABS {
        return Err("恢复草稿超过 20 个标签的限制。".to_string());
    }

    let mut total_bytes = 0usize;
    let mut parsed = Vec::with_capacity(raw_docs.len());

    for item in raw_docs {
        let d = item.as_object().ok_or_else(|| "草稿文本缺失或格式无效。".to_string())?;
        let text = d
            .get("text")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "草稿文本缺失或格式无效。".to_string())?
            .to_string();

        let (path, kind, extension, eol_policy, read_only, bom, eol) =
            if matches!(version, Some(3 | 4)) {
                let kind_str = d
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                let allowed = if version == Some(4) {
                    matches!(kind_str, "markdown" | "txt" | "c" | "h" | "json")
                } else {
                    matches!(kind_str, "markdown" | "txt")
                };
                if !allowed {
                    return Err("文档恢复元数据无效。".to_string());
                }
                let ext = d
                    .get("extension")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                if ext != document_extension(kind_str) {
                    return Err("文档恢复元数据无效。".to_string());
                }
                let eol_pol = d
                    .get("eolPolicy")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                if !matches!(eol_pol, "lf" | "crlf" | "none" | "mixed" | "cr") {
                    return Err("文档恢复元数据无效。".to_string());
                }
                let ro = d
                    .get("readOnly")
                    .and_then(|v| v.as_bool())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                let bom_val = d
                    .get("bom")
                    .and_then(|v| v.as_bool())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                let eol_str = d
                    .get("eol")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "文档恢复元数据无效。".to_string())?;
                if eol_str != "\n" && eol_str != "\r\n" {
                    return Err("文档恢复元数据无效。".to_string());
                }
                let path_val = match d.get("path") {
                    Some(Value::Null) | None => None,
                    Some(Value::String(s)) => {
                        if document_kind(s)? != kind_str {
                            return Err("恢复草稿路径与文档类型不一致。".to_string());
                        }
                        Some(s.clone())
                    }
                    _ => return Err("恢复草稿路径无效。".to_string()),
                };
                if is_raw_text(kind_str) {
                    let actual = detect_eol_policy(&text);
                    if !ro && (matches!(actual, "mixed" | "cr") || matches!(eol_pol, "mixed" | "cr"))
                    {
                        return Err("原文恢复草稿的可编辑属性不安全。".to_string());
                    }
                    if !ro && actual == "crlf" && eol_pol != "crlf" {
                        return Err("原文恢复草稿的换行元数据不一致。".to_string());
                    }
                }
                (
                    path_val,
                    kind_str.to_string(),
                    ext.to_string(),
                    eol_pol.to_string(),
                    ro,
                    bom_val,
                    eol_str.to_string(),
                )
            } else {
                let path_val = d.get("path").and_then(|v| v.as_str()).map(|s| s.to_string());
                let bom_val = d.get("bom").and_then(|v| v.as_bool()).unwrap_or(false);
                let eol_str = match d.get("eol").and_then(|v| v.as_str()) {
                    Some("\r\n") => "\r\n".to_string(),
                    _ => "\n".to_string(),
                };
                if let Some(ref p) = path_val {
                    if let Ok(k) = document_kind(p) {
                        if is_raw_text(k) {
                            (
                                path_val.clone(),
                                k.to_string(),
                                document_extension(k).to_string(),
                                detect_eol_policy(&text).to_string(),
                                true,
                                bom_val,
                                eol_str,
                            )
                        } else {
                            (
                                path_val.clone(),
                                "markdown".to_string(),
                                ".md".to_string(),
                                detect_eol_policy(&text).to_string(),
                                false,
                                bom_val,
                                eol_str,
                            )
                        }
                    } else {
                        (
                            path_val.clone(),
                            "markdown".to_string(),
                            ".md".to_string(),
                            detect_eol_policy(&text).to_string(),
                            false,
                            bom_val,
                            eol_str,
                        )
                    }
                } else {
                    (
                        None,
                        "markdown".to_string(),
                        ".md".to_string(),
                        detect_eol_policy(&text).to_string(),
                        false,
                        bom_val,
                        eol_str,
                    )
                }
            };

        if is_raw_text(&kind) {
            validate_text_scalars(&text, !read_only)?;
        }
        if text.len() > MAX_DOCUMENT {
            return Err("单篇恢复草稿超过 12 MB。".to_string());
        }
        total_bytes += text.len();
        if total_bytes > MAX_SESSION {
            return Err("恢复草稿合计超过 48 MB。".to_string());
        }
        parsed.push(RecoveryDraft {
            path,
            text,
            bom,
            eol,
            kind,
            extension,
            eol_policy,
            read_only,
        });
    }

    let raw_active = obj
        .get("active")
        .and_then(|v| v.as_u64())
        .map(|n| n as usize)
        .unwrap_or(0);
    let active = if parsed.is_empty() {
        0
    } else {
        raw_active.min(parsed.len() - 1)
    };
    Ok(ParsedRecovery {
        documents: parsed,
        active,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_editable_mixed_raw_draft() {
        let json = r#"{"version":3,"documents":[{"path":null,"text":"a\r\nb\n","kind":"txt","extension":".txt","eolPolicy":"lf","readOnly":false,"bom":false,"eol":"\n"}]}"#;
        let err = parse_recovery(json).unwrap_err();
        assert!(err.contains("原文恢复草稿的可编辑属性不安全"));
    }

    #[test]
    fn accepts_valid_v4_draft() {
        let json = r#"{"version":4,"active":0,"documents":[{"path":null,"text":"int x = 1;\n","kind":"c","extension":".c","eolPolicy":"crlf","readOnly":false,"bom":true,"eol":"\r\n"}]}"#;
        let parsed = parse_recovery(json).unwrap();
        assert_eq!(parsed.documents.len(), 1);
        assert_eq!(parsed.documents[0].kind, "c");
        assert!(!parsed.documents[0].read_only);
    }
}
