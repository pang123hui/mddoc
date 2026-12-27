use percent_encoding::percent_decode_str;
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub const MAX_DOCUMENT: usize = 12 * 1024 * 1024;
pub const MAX_IMAGE: usize = 24 * 1024 * 1024;

pub fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

/// Normalize Windows verbatim `\\?\` prefix for reliable case-insensitive boundary comparison.
pub fn strip_verbatim(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{}", rest))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

pub fn path_eq_ci(a: &Path, b: &Path) -> bool {
    let sa = strip_verbatim(a).to_string_lossy().to_lowercase();
    let sb = strip_verbatim(b).to_string_lossy().to_lowercase();
    sa == sb
}

/// Lexical containment check (case-insensitive on Windows).
pub fn inside(root: &Path, target: &Path) -> bool {
    let r = strip_verbatim(root);
    let t = strip_verbatim(target);
    let r_comps: Vec<String> = r
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
        .collect();
    let t_comps: Vec<String> = t
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
        .collect();
    if t_comps.len() < r_comps.len() {
        return false;
    }
    r_comps.iter().zip(t_comps.iter()).all(|(a, b)| a == b)
}

#[derive(Debug, Clone)]
pub struct DecodedDocument {
    pub text: String,
    pub bom: bool,
    pub eol: String,
}

pub fn decode_document(bytes: &[u8]) -> Result<DecodedDocument, String> {
    if bytes.len() > MAX_DOCUMENT {
        return Err("文档超过 12 MB，请使用适合超大文件的编辑器。".to_string());
    }
    if bytes.contains(&0) {
        return Err("仅支持 UTF-8 文本文件，请先将文件转为 UTF-8。".to_string());
    }
    let bom = bytes.len() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
    let body = if bom { &bytes[3..] } else { bytes };
    let text = std::str::from_utf8(body)
        .map_err(|_| "仅支持 UTF-8 文本文件，请先将文件转为 UTF-8。".to_string())?
        .to_string();
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" }.to_string();
    Ok(DecodedDocument { text, bom, eol })
}

pub fn encode_document(text: &str, bom: bool, eol: &str) -> Vec<u8> {
    let lf = text.replace("\r\n", "\n");
    let body = if eol == "\r\n" {
        lf.replace('\n', "\r\n")
    } else {
        lf
    };
    let mut out = Vec::with_capacity(body.len() + if bom { 3 } else { 0 });
    if bom {
        out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    out.extend_from_slice(body.as_bytes());
    out
}

pub fn has_allowed_image_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "avif")
    )
}

/// Strict per-document local image path resolver matching `src/file-utils.js#imagePath`.
/// Rejects URL schemes, absolute/UNC paths, drive letters, `..` traversal, symlinks escaping root,
/// non-raster extensions, and files > 24 MiB.
pub fn image_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if relative.is_empty() || relative.len() > 4096 {
        return Err("图片路径无效。".to_string());
    }
    let decoded = percent_decode_str(relative)
        .decode_utf8()
        .map_err(|_| "图片路径含有无效的 URL 编码。".to_string())?
        .into_owned();
    if decoded.is_empty()
        || decoded.starts_with('/')
        || decoded.starts_with('\\')
        || decoded.contains('\0')
        || decoded.contains(':')
        || has_scheme_prefix(&decoded)
    {
        return Err("仅允许文档目录内的相对图片路径。".to_string());
    }

    let mut resolved = root.to_path_buf();
    for part in decoded.split(['/', '\\']) {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err("仅允许文档目录内的相对图片路径。".to_string());
        }
        resolved.push(part);
    }

    if !inside(root, &resolved) || !has_allowed_image_ext(&resolved) {
        return Err("图片不在允许的目录内或格式不受支持。".to_string());
    }

    let real_root = fs::canonicalize(root).map_err(|_| "文档目录不存在。".to_string())?;
    let real_target = fs::canonicalize(&resolved).map_err(|_| "图片文件不存在。".to_string())?;
    if !inside(&real_root, &real_target) || !has_allowed_image_ext(&real_target) {
        return Err("不允许通过链接访问目录之外的文件。".to_string());
    }
    let meta = fs::metadata(&real_target).map_err(|_| "无法读取图片属性。".to_string())?;
    if !meta.is_file() {
        return Err("图片路径不是普通文件。".to_string());
    }
    if meta.len() as usize > MAX_IMAGE {
        return Err("图片超过 24 MB。".to_string());
    }
    Ok(strip_verbatim(&real_target))
}

fn has_scheme_prefix(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    for &b in &bytes[1..] {
        if b == b':' {
            return true;
        }
        if !(b.is_ascii_alphanumeric() || b == b'+' || b == b'-' || b == b'.') {
            return false;
        }
    }
    false
}

pub fn is_unc_path(path: &Path) -> bool {
    let s = strip_verbatim(path).to_string_lossy().to_string();
    s.starts_with(r"\\") || s.starts_with("//")
}

pub fn is_windows_drive_path(path: &Path) -> bool {
    let s = strip_verbatim(path).to_string_lossy().to_string();
    let b = s.as_bytes();
    b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')
}

pub fn is_reserved_windows_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").trim_end().to_lowercase();
    matches!(
        stem.as_str(),
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "conin$"
            | "conout$"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "com¹"
            | "com²"
            | "com³"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
            | "lpt¹"
            | "lpt²"
            | "lpt³"
    )
}

/// Check NTFS hardlink count (`nNumberOfLinks`) on Windows using Win32 `GetFileInformationByHandle`.
#[cfg(windows)]
pub fn file_link_count(path: &Path) -> Result<u32, String> {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    struct Filetime {
        low: u32,
        high: u32,
    }
    #[repr(C)]
    struct ByHandleFileInfo {
        attrs: u32,
        creation: Filetime,
        access: Filetime,
        write: Filetime,
        volume_serial: u32,
        size_high: u32,
        size_low: u32,
        num_links: u32,
        index_high: u32,
        index_low: u32,
    }
    extern "system" {
        fn GetFileInformationByHandle(handle: *mut std::ffi::c_void, info: *mut ByHandleFileInfo) -> i32;
    }
    let f = fs::File::open(path).map_err(|_| "无法打开目标文件进行安全检查。".to_string())?;
    let mut info = std::mem::MaybeUninit::<ByHandleFileInfo>::zeroed();
    let ok = unsafe { GetFileInformationByHandle(f.as_raw_handle(), info.as_mut_ptr()) };
    if ok == 0 {
        return Err("无法读取文件链接属性。".to_string());
    }
    Ok(unsafe { info.assume_init().num_links })
}

#[cfg(not(windows))]
pub fn file_link_count(_path: &Path) -> Result<u32, String> {
    Ok(1)
}

/// Atomic file write with optional `.bak` backup and optional `fsync`.
pub fn atomic_write(file: &Path, bytes: &[u8], backup: bool) -> Result<(), String> {
    atomic_write_opts(file, bytes, backup, true)
}

pub fn atomic_write_opts(
    file: &Path,
    bytes: &[u8],
    backup: bool,
    sync_disk: bool,
) -> Result<(), String> {
    let parent = file.parent().ok_or_else(|| "目标文件路径无效。".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目标目录：{}", e))?;
    }
    let fname = file
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "目标文件名无效。".to_string())?;
    let rand_tag = &Uuid::new_v4().simple().to_string()[..12];
    let temp = parent.join(format!("{}.{}.tmp", fname, rand_tag));
    let bak_temp = if backup {
        Some(parent.join(format!("{}.bak.{}.tmp", fname, rand_tag)))
    } else {
        None
    };

    let write_res = (|| -> Result<(), std::io::Error> {
        let mut f = OpenOptions::new().write(true).create_new(true).open(&temp)?;
        f.write_all(bytes)?;
        if sync_disk {
            f.sync_all().ok();
        }
        drop(f);

        if let Some(ref bt) = bak_temp {
            if file.exists() {
                fs::copy(file, bt)?;
                let bak = parent.join(format!("{}.bak", fname));
                fs::rename(bt, &bak)?;
            }
        }
        fs::rename(&temp, file)?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&temp);
        if let Some(ref bt) = bak_temp {
            let _ = fs::remove_file(bt);
        }
    }
    write_res.map_err(|e| map_write_error(&e))
}

pub fn map_write_error(err: &std::io::Error) -> String {
    use std::io::ErrorKind::*;
    match err.kind() {
        PermissionDenied => "没有写入目标文件的权限，请检查文件是否只读或被其他程序锁定。".to_string(),
        NotFound => "目标目录不存在，请先确认路径后重试。".to_string(),
        AlreadyExists => "目标路径已存在冲突文件，请重试。".to_string(),
        _ => {
            let raw = err.raw_os_error();
            if raw == Some(32) || raw == Some(33) {
                "文件正被其他程序占用，暂时无法保存，请关闭占用程序后重试。".to_string()
            } else if raw == Some(112) {
                "磁盘空间不足，无法完成保存。".to_string()
            } else {
                format!("保存文件失败：{}", err)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_and_encode_bom_crlf() {
        let raw = b"\xef\xbb\xbf# Title\r\n\r\nHello\r\n";
        let d = decode_document(raw).unwrap();
        assert!(d.bom);
        assert_eq!(d.eol, "\r\n");
        assert_eq!(d.text, "# Title\r\n\r\nHello\r\n");
        let re = encode_document(&d.text, d.bom, &d.eol);
        assert_eq!(re, raw);
    }

    #[test]
    fn reject_nul_and_invalid_utf8() {
        assert!(decode_document(&[0xFF, 0xFE, 0x41]).is_err());
        assert!(decode_document(b"abc\0def").is_err());
    }

    #[test]
    fn image_path_blocks_traversal_and_schemes() {
        let dir = std::env::temp_dir().join(format!("mddoc_img_test_{}", Uuid::new_v4()));
        fs::create_dir_all(dir.join("assets")).unwrap();
        let img = dir.join("assets").join("a #1.png");
        fs::write(&img, b"fake").unwrap();

        assert!(image_path(&dir, "assets/a%20%231.png").is_ok());
        assert!(image_path(&dir, "../secret.png").is_err());
        assert!(image_path(&dir, "%2e%2e/secret.png").is_err());
        assert!(image_path(&dir, "/abs.png").is_err());
        assert!(image_path(&dir, "C:/Windows/win.ini").is_err());
        assert!(image_path(&dir, "https://example.com/a.png").is_err());
        assert!(image_path(&dir, "assets/a%20%231.svg").is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn atomic_write_creates_backup() {
        let dir = std::env::temp_dir().join(format!("mddoc_aw_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("doc.md");
        fs::write(&f, b"v1").unwrap();
        atomic_write(&f, b"v2", true).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"v2");
        assert_eq!(fs::read(dir.join("doc.md.bak")).unwrap(), b"v1");
        let _ = fs::remove_dir_all(&dir);
    }
}
