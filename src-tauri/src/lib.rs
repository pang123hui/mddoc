mod capacity;
mod copy_doc;
mod doc_kind;
mod export_docx;
mod export_service;
mod file_utils;
mod local_link;
mod recovery;
mod state;

use base64::Engine;
use capacity::{validate_planned_edit, CapacityDoc, MAX_SESSION, MAX_TABS};
use copy_doc::{prepare_copy, write_copy, CopyResult};
use doc_kind::{
    detect_eol_policy, document_extension, document_kind, encode_text_document, is_raw_text,
    text_capabilities, validate_text_scalars,
};
use export_service::{
    export_docx_file, export_html_file, export_rendered_file, resolve_export_title,
    ExportPageStore, ExportPayload,
};
use file_utils::{
    atomic_write, encode_document, image_path, inside, path_eq_ci, sha256_hex, strip_verbatim,
    MAX_DOCUMENT, MAX_IMAGE,
};
use flate2::read::GzDecoder;
use local_link::{resolve_local_link, LocalLinkKind};
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use pulldown_cmark::{Event, Options, Parser, Tag};
use recovery::parse_recovery;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use state::{
    disk_state, file_fingerprint, flush_recovery_now_sync, is_valid_dropped_file,
    normalize_window_position, parse_launch_files, probe_disk_snapshot, theme_bg_rgb,
    write_prefs_if_newer, write_recovery_payload_offlock, AppState, DocumentRecord,
    ExternalReservation, FinishedReload, MonitorProbe, Preferences, SafeDocument, WindowPrefs,
    SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, WELCOME_MD,
};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::http::{header, Method, Response as HttpResponse, StatusCode};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{
    AppHandle, DragDropEvent, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use uuid::Uuid;

// Embed slim Rust-specific offline help assets generated into src-tauri/gen/help by scripts/build.js.
const HELP_CHANGELOG: &str = include_str!("../gen/help/changelog.txt");
const HELP_LICENSES_GZ: &[u8] = include_bytes!("../gen/help/help-data-rust.json.gz");

// Encode URL path components preserving portable unreserved characters (- _ . ~) matching encodeURIComponent + [!'()*]
const PORTABLE_PATH_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

const MAX_BATCH_IMAGE_BYTES: usize = 64 * 1024 * 1024;

pub struct SharedState(pub Arc<Mutex<AppState>>, pub Arc<Mutex<()>>);

/// Strict caller verification for every custom Tauri command (mirrors Electron sender/mainFrame/URL guard).
fn ensure_main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Unauthorized".to_string());
    }
    let url = window.url().map_err(|_| "Unauthorized".to_string())?;
    let valid_origin = url.scheme() == "http"
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(url.path(), "/" | "/index.html");
    if !valid_origin {
        return Err("Unauthorized".to_string());
    }
    Ok(())
}

fn href_matches(candidate: &str, target: &str) -> bool {
    let c = candidate.trim();
    let t = target.trim();
    if c.is_empty() || t.is_empty() {
        return false;
    }
    if c == t {
        return true;
    }
    let c_dec = percent_decode_str(c).decode_utf8_lossy();
    let t_dec = percent_decode_str(t).decode_utf8_lossy();
    c_dec == t_dec
}

fn html_contains_anchor_href(html: &str, target: &str) -> bool {
    let bytes = html.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let Some(rel) = html[i..].find('<') else { break };
        let start = i + rel;
        let Some(end_rel) = html[start..].find('>') else { break };
        let tag = &html[start + 1..start + end_rel];
        let trimmed = tag.trim_start();
        if trimmed.len() >= 2
            && trimmed.as_bytes()[0].eq_ignore_ascii_case(&b'a')
            && trimmed.as_bytes()[1].is_ascii_whitespace()
        {
            let rest = &trimmed[1..];
            let rest_bytes = rest.as_bytes();
            let mut j = 0usize;
            while j < rest_bytes.len() {
                while j < rest_bytes.len() && rest_bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                let n_start = j;
                while j < rest_bytes.len()
                    && !rest_bytes[j].is_ascii_whitespace()
                    && rest_bytes[j] != b'='
                    && rest_bytes[j] != b'/'
                {
                    j += 1;
                }
                let attr_name = &rest[n_start..j];
                while j < rest_bytes.len() && rest_bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                let mut val = "";
                if j < rest_bytes.len() && rest_bytes[j] == b'=' {
                    j += 1;
                    while j < rest_bytes.len() && rest_bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < rest_bytes.len() && (rest_bytes[j] == b'"' || rest_bytes[j] == b'\'') {
                        let q = rest_bytes[j];
                        j += 1;
                        let v_start = j;
                        while j < rest_bytes.len() && rest_bytes[j] != q {
                            j += 1;
                        }
                        val = &rest[v_start..j];
                        if j < rest_bytes.len() {
                            j += 1;
                        }
                    } else {
                        let v_start = j;
                        while j < rest_bytes.len() && !rest_bytes[j].is_ascii_whitespace() {
                            j += 1;
                        }
                        val = &rest[v_start..j];
                    }
                }
                if attr_name.eq_ignore_ascii_case("href") && href_matches(val, target) {
                    return true;
                }
            }
        }
        i = start + end_rel + 1;
    }
    false
}

/// Server-side verification that `href` genuinely appears as a link in the authoritative Markdown text.
/// Handles percent-encoded Chinese/space paths and restricts HTML matching to actual HTML events.
fn document_contains_link_href(markdown: &str, href: &str) -> bool {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);
    let target = href.trim();
    if target.is_empty() {
        return false;
    }
    for event in Parser::new_ext(markdown, opts) {
        match event {
            Event::Start(Tag::Link { dest_url, .. }) => {
                if href_matches(&dest_url, target) {
                    return true;
                }
            }
            Event::Html(html) | Event::InlineHtml(html) => {
                if html_contains_anchor_href(&html, target) {
                    return true;
                }
            }
            _ => {}
        }
    }
    false
}

fn resolve_data_dir() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if let Ok(test_dir) = std::env::var("MDDOC_TEST_DATA") {
        let trimmed = test_dir.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            let abs = std::path::absolute(p).unwrap_or_else(|_| {
                if p.is_absolute() {
                    p.to_path_buf()
                } else {
                    cwd.join(p)
                }
            });
            return strip_verbatim(&abs);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return strip_verbatim(&dir.join("data"));
        }
    }
    strip_verbatim(&cwd.join("data"))
}

fn update_window_title(app: &AppHandle, state: &AppState) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_title(&state.window_title());
    }
}

fn run_two_phase_monitor(app: &AppHandle, shared: &Arc<Mutex<AppState>>) {
    let snapshots = {
        let Ok(s) = shared.lock() else { return };
        s.collect_monitor_snapshots()
    };
    if snapshots.is_empty() {
        return;
    }
    let probes: Vec<MonitorProbe> = snapshots.iter().map(probe_disk_snapshot).collect();
    let events = {
        let Ok(mut s) = shared.lock() else { return };
        s.apply_monitor_probes(probes)
    };
    for ev in events {
        let _ = app.emit_to("main", "mddoc:external-change", &ev);
    }
}

fn guess_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    }
}

// =========================================================================
// Tauri Commands (strictly guarded by ensure_main_window)
// =========================================================================

#[tauri::command]
fn mddoc_renderer_ready(
    window: WebviewWindow,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    if let Ok(mut s) = shared.0.lock() {
        s.renderer_ready = true;
    }
    Ok(true)
}

#[tauri::command]
fn mddoc_bootstrap(
    window: WebviewWindow,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let (payload, has_disk_docs) = {
        let s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        let doc = s.active_doc().clone();
        let safe = s.safe_doc(&doc);
        let has_paths = s.documents.iter().any(|d| d.path.is_some());
        (
            json!({
                "document": safe,
                "preferences": s.prefs,
                "version": app.package_info().version.to_string(),
                "dataDir": s.data_dir.to_string_lossy(),
            }),
            has_paths,
        )
    };
    if has_disk_docs {
        let app_bg = app.clone();
        let shared_bg = shared.0.clone();
        tauri::async_runtime::spawn_blocking(move || run_two_phase_monitor(&app_bg, &shared_bg));
    }
    Ok(payload)
}

#[tauri::command]
fn mddoc_refresh_preferences(
    window: WebviewWindow,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Preferences, String> {
    ensure_main_window(&window)?;
    run_two_phase_monitor(&app, &shared.0);
    let s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    Ok(s.prefs.clone())
}

#[tauri::command]
fn mddoc_clear_recent(
    window: WebviewWindow,
    shared: tauri::State<'_, SharedState>,
) -> Result<Preferences, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    s.update_prefs_transactional(|prefs| {
        prefs.recent.clear();
    })?;
    Ok(s.prefs.clone())
}

#[tauri::command]
fn mddoc_preferences(
    window: WebviewWindow,
    changes: Value,
    shared: tauri::State<'_, SharedState>,
) -> Result<Preferences, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    let mut theme_changed = false;
    s.update_prefs_transactional(|prefs| {
        if let Some(obj) = changes.as_object() {
            if let Some(t) = obj.get("theme").and_then(|v| v.as_str()) {
                if matches!(t, "light" | "dark") && prefs.theme != t {
                    prefs.theme = t.to_string();
                    theme_changed = true;
                }
            }
            if let Some(fs) = obj.get("fontSize").and_then(|v| v.as_i64()) {
                if (14..=26).contains(&fs) {
                    prefs.font_size = fs as i32;
                }
            }
            if let Some(pw) = obj.get("pageWidth").and_then(|v| v.as_str()) {
                if matches!(pw, "wide" | "reading") {
                    prefs.page_width = pw.to_string();
                }
            }
            if let Some(sw) = obj.get("sidebarWidth").and_then(|v| v.as_i64()) {
                let sw = sw as i32;
                if (SIDEBAR_MIN_WIDTH..=SIDEBAR_MAX_WIDTH).contains(&sw) {
                    prefs.sidebar_width = Some(sw);
                }
            }
            if let Some(hc) = obj.get("headerCollapsed").and_then(|v| v.as_bool()) {
                prefs.header_collapsed = hc;
            }
            if let Some(sh) = obj.get("sidebarHidden").and_then(|v| v.as_bool()) {
                prefs.sidebar_hidden = sh;
            }
            if let Some(pl) = obj.get("pdfLandscape").and_then(|v| v.as_bool()) {
                prefs.pdf_landscape = pl;
            }
            if let Some(pn) = obj.get("pdfPageNumbers").and_then(|v| v.as_bool()) {
                prefs.pdf_page_numbers = pn;
            }
        }
    })?;
    if theme_changed {
        let (r, g, b) = theme_bg_rgb(&s.prefs.theme);
        let _ = window.set_background_color(Some(tauri::window::Color(r, g, b, 255)));
    }
    Ok(s.prefs.clone())
}

#[tauri::command]
fn mddoc_new(
    window: WebviewWindow,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if s.busy || !s.reservations.is_empty() {
        return Ok(json!({ "busy": true }));
    }
    s.check_capacity(0)?;
    let fresh = DocumentRecord::empty();
    let id = fresh.id.clone();
    s.documents.push(fresh);
    s.active_id = id;
    s.schedule_recovery();
    update_window_title(&app, &s);
    let doc = s.active_doc().clone();
    Ok(serde_json::to_value(s.safe_doc(&doc)).map_err(|e| e.to_string())?)
}

#[tauri::command]
fn mddoc_activate(
    window: WebviewWindow,
    id: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let safe = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        if s.find_doc(&id).is_none() {
            return Err("文档标签已关闭。".to_string());
        }
        let changed = s.active_id != id;
        s.active_id = id;
        if changed && s.documents.iter().any(|d| d.dirty) {
            s.schedule_recovery();
        }
        update_window_title(&app, &s);
        let doc = s.active_doc().clone();
        s.safe_doc(&doc)
    };
    run_two_phase_monitor(&app, &shared.0);
    Ok(serde_json::to_value(safe).map_err(|e| e.to_string())?)
}

#[tauri::command]
fn mddoc_preflight_edit(
    window: WebviewWindow,
    id: String,
    text: String,
    generation: u64,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    let s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if s.active_id != id || s.reservations.contains_key(&id) {
        return Err("文档状态已变化，未执行替换。请重试。".to_string());
    }
    let target = s
        .find_doc(&id)
        .ok_or_else(|| "文档状态已变化，未执行替换。请重试。".to_string())?;
    if target.generation != generation {
        return Err("文档状态已变化，未执行替换。请重试。".to_string());
    }
    let other_bytes: usize = s
        .documents
        .iter()
        .filter(|d| d.id != id)
        .map(|d| d.text.len())
        .sum();
    let cap_doc = CapacityDoc {
        kind: &target.kind,
        read_only: target.read_only,
        bom: target.bom,
        eol: &target.eol,
        eol_policy: &target.eol_policy,
    };
    validate_planned_edit(&cap_doc, &text, other_bytes)?;
    Ok(true)
}

#[tauri::command]
fn mddoc_change(
    window: WebviewWindow,
    id: String,
    text: String,
    dirty: bool,
    generation: u64,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if s.reservations.contains_key(&id) {
        return Err("文档版本已改变，未应用过期编辑。".to_string());
    }
    let Some(idx) = s.documents.iter().position(|d| d.id == id) else {
        return Ok(false);
    };
    if s.documents[idx].generation != generation {
        return Err("文档版本已改变，未应用过期编辑。".to_string());
    }
    if text.len() > MAX_DOCUMENT {
        return Err("文档过大。".to_string());
    }
    let is_raw = is_raw_text(&s.documents[idx].kind);
    if is_raw && s.documents[idx].read_only {
        if text != s.documents[idx].text || dirty != s.documents[idx].dirty {
            return Err("只读原文文档不能修改。".to_string());
        }
        return Ok(true);
    }
    if is_raw && dirty {
        validate_text_scalars(&text, true)?;
        if text.contains('\r') {
            return Err("原文编辑内容必须使用 LF 换行。".to_string());
        }
    }
    let proposed = if dirty {
        text
    } else {
        s.documents[idx].original.clone()
    };
    let proposed_bytes = proposed.len();
    if s.session_bytes(0, Some(&id), proposed_bytes) > MAX_SESSION {
        return Err("打开文档的文本总量限制为 48 MB。请先撤销本次编辑或缩小当前文本，再保存或关闭其他标签。".to_string());
    }
    if s.documents[idx].dirty == dirty && s.documents[idx].text == proposed {
        return Ok(true);
    }
    let was_active_dirty = s.active_id == id && s.documents[idx].dirty;
    s.documents[idx].text = proposed;
    s.documents[idx].dirty = dirty;
    // Schedule 500ms debounced off-lock recovery write (sub-millisecond flush!)
    s.schedule_recovery();
    let now_active_dirty = s.active_id == id && dirty;
    let next_title = if s.active_id == id && was_active_dirty != now_active_dirty {
        Some(s.window_title())
    } else {
        None
    };
    drop(s);
    if let Some(title) = next_title {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.set_title(&title);
        }
    }
    Ok(true)
}

#[tauri::command]
async fn mddoc_open(
    window: WebviewWindow,
    recent_index: Option<usize>,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        s.busy = true;
    }

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let result = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let picked_path: Option<(String, bool)> = if let Some(idx) = recent_index {
            let s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            s.prefs.recent.get(idx).cloned().map(|p| (p, true))
        } else {
            let chosen = app_clone
                .dialog()
                .file()
                .set_title("打开 Markdown / TXT / C / H / JSON")
                .add_filter(
                    "Markdown / 文本 / 代码",
                    &["md", "markdown", "mdown", "txt", "c", "h", "json"],
                )
                .blocking_pick_file();
            match chosen {
                Some(fp) => {
                    let pb = fp.into_path().map_err(|e| format!("无效路径：{}", e))?;
                    Some((pb.to_string_lossy().to_string(), false))
                }
                None => None,
            }
        };

        let Some((file, is_recent)) = picked_path else {
            return Ok(Value::Null);
        };

        let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
        match s.load_file(&file) {
            Ok(safe) => {
                update_window_title(&app_clone, &s);
                Ok(serde_json::to_value(safe).map_err(|e| e.to_string())?)
            }
            Err(err) => {
                if is_recent && !Path::new(&file).exists() {
                    let _ = s.update_prefs_transactional(|prefs| {
                        prefs.recent.retain(|p| !p.eq_ignore_ascii_case(&file));
                    });
                    return Ok(json!({
                        "missingRecent": true,
                        "path": file,
                        "preferences": s.prefs,
                    }));
                }
                Err(err)
            }
        }
    })
    .await
    .map_err(|e| format!("打开任务异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    result
}

#[tauri::command]
async fn mddoc_save(
    window: WebviewWindow,
    save_as: bool,
    id: Option<String>,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let target_doc_id = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        let target_id = id.unwrap_or_else(|| s.active_id.clone());
        if target_id != s.active_id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        s.busy = true;
        target_id
    };

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || {
        save_document_inner(&app_clone, &shared_arc, &target_doc_id, save_as)
    })
    .await
    .map_err(|e| format!("保存任务异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

fn verify_snapshot_unchanged(shared: &Arc<Mutex<AppState>>, snapshot: &DocumentRecord) -> Result<(), String> {
    let s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
    let cur = s
        .find_doc(&snapshot.id)
        .ok_or_else(|| "文档在保存期间已关闭，未写入文件。".to_string())?;
    if cur.text != snapshot.text
        || cur.generation != snapshot.generation
        || cur.bom != snapshot.bom
        || cur.eol != snapshot.eol
        || cur.path != snapshot.path
    {
        return Err("文档在保存对话框打开期间发生变化，未写入文件，请重新保存。".to_string());
    }
    Ok(())
}

fn save_document_inner(
    app: &AppHandle,
    shared: &Arc<Mutex<AppState>>,
    doc_id: &str,
    save_as: bool,
) -> Result<Value, String> {
    let snapshot = {
        let s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
        s.find_doc(doc_id)
            .cloned()
            .ok_or_else(|| "文档标签已关闭。".to_string())?
    };

    let mut target_path = if save_as || snapshot.path.is_none() {
        let is_raw = is_raw_text(&snapshot.kind);
        let ext = document_extension(&snapshot.kind);
        let filters: Vec<&str> = if is_raw {
            vec![snapshot.kind.as_str()]
        } else {
            vec!["md", "markdown", "mdown"]
        };
        let title = if is_raw {
            format!("保存 UTF-8 {}", snapshot.kind.to_ascii_uppercase())
        } else {
            "保存 Markdown 文档".to_string()
        };
        let default_name = snapshot
            .path
            .as_deref()
            .and_then(|p| Path::new(p).file_name())
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("未命名{}", ext));

        let mut builder = app
            .dialog()
            .file()
            .set_title(&title)
            .set_file_name(&default_name)
            .add_filter(if is_raw { "原文" } else { "Markdown" }, &filters);
        if let Some(ref existing) = snapshot.path {
            if let Some(parent) = Path::new(existing).parent() {
                builder = builder.set_directory(parent);
            }
        }
        let Some(chosen) = builder.blocking_save_file() else {
            return Ok(Value::Null);
        };
        let mut pb = chosen.into_path().map_err(|e| format!("路径无效：{}", e))?;
        let chosen_ext = pb
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if !filters.contains(&chosen_ext.as_str()) {
            let mut os = pb.into_os_string();
            os.push(ext);
            pb = PathBuf::from(os);
        }
        pb
    } else {
        PathBuf::from(snapshot.path.as_ref().unwrap())
    };

    let same_as_orig = snapshot
        .path
        .as_deref()
        .map(|p| path_eq_ci(Path::new(p), &target_path))
        .unwrap_or(false);

    let prechecked = if same_as_orig {
        Some(disk_state(&target_path)?)
    } else {
        None
    };

    target_path = if target_path.exists() {
        strip_verbatim(
            &fs::canonicalize(&target_path).map_err(|e| format!("无法解析目标路径：{}", e))?,
        )
    } else {
        let parent = target_path
            .parent()
            .ok_or_else(|| "目标父目录无效。".to_string())?;
        let real_parent = strip_verbatim(
            &fs::canonicalize(parent).map_err(|e| format!("目标目录不存在：{}", e))?,
        );
        real_parent.join(
            target_path
                .file_name()
                .ok_or_else(|| "目标文件名无效。".to_string())?,
        )
    };

    let target_str = target_path.to_string_lossy().to_string();
    if document_kind(&target_str)? != snapshot.kind {
        return Err("保存目标的实际文件类型与当前文档不一致。".to_string());
    }

    // Check conflict with another open tab
    {
        let s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
        let occupied = s.documents.iter().any(|d| {
            d.id != snapshot.id
                && d.path
                    .as_deref()
                    .map(|p| path_eq_ci(Path::new(p), &target_path))
                    .unwrap_or(false)
        });
        if occupied {
            return Err("目标文件已在另一个标签打开。请切换到该标签，或选择不同文件名。".to_string());
        }
    }

    // Warn when saving Markdown with relative images into a different folder
    if !is_raw_text(&snapshot.kind) {
        if let Some(ref orig_path) = snapshot.path {
            let orig_dir = Path::new(orig_path).parent();
            let new_dir = target_path.parent();
            if let (Some(od), Some(nd)) = (orig_dir, new_dir) {
                if !path_eq_ci(od, nd) && snapshot.text.contains("![") {
                    let proceed = app
                        .dialog()
                        .message("另存到新目录时，已有相对图片链接不会自动搬移。请同时复制图片文件夹，或保存在原目录。")
                        .title("另存为提示")
                        .kind(MessageDialogKind::Info)
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "继续另存".to_string(),
                            "取消".to_string(),
                        ))
                        .blocking_show();
                    if !proceed {
                        return Ok(Value::Null);
                    }
                }
            }
        }
    }

    let bytes = if is_raw_text(&snapshot.kind) {
        let b = encode_text_document(
            &snapshot.text,
            snapshot.read_only,
            snapshot.dirty,
            snapshot.bom,
            &snapshot.eol_policy,
        )?;
        if b.len() > MAX_DOCUMENT {
            return Err("编码后的文档超过 12 MB，未写入文件。".to_string());
        }
        let s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
        let text_size = b.len().saturating_sub(if snapshot.bom { 3 } else { 0 });
        if s.session_bytes(0, Some(&snapshot.id), text_size) > MAX_SESSION {
            return Err("保存后的文档文本总量超过 48 MB，未写入文件。".to_string());
        }
        b
    } else {
        encode_document(&snapshot.text, snapshot.bom, &snapshot.eol)
    };

    // External conflict guard when overwriting original path
    if same_as_orig {
        let observed = match prechecked {
            Some(v) => v,
            None => disk_state(&target_path)?,
        };
        if observed != snapshot.disk_hash {
            let missing = observed.is_none();
            if missing {
                if let Ok(mut s) = shared.lock() {
                    if let Some(d) = s.find_doc_mut(doc_id) {
                        d.preserve_missing = true;
                    }
                    s.schedule_recovery();
                }
            }
            let proceed = app
                .dialog()
                .message(if missing {
                    "当前内容仍保留。是否在原路径重新创建文件？"
                } else {
                    "磁盘内容已被其他程序修改。覆盖前会保留 .bak 备份，是否继续覆盖？"
                })
                .title(if missing {
                    "原文件已删除或移动"
                } else {
                    "文件已被其他程序修改"
                })
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    if missing { "重新创建" } else { "覆盖" }.to_string(),
                    "取消".to_string(),
                ))
                .blocking_show();
            if !proceed {
                return Ok(Value::Null);
            }
            if disk_state(&target_path)? != observed {
                return Err("磁盘文件持续变化，未写入。请稍后重试。".to_string());
            }
        }
    }

    // P0-4 fix: Verify document snapshot was not mutated by concurrent mddoc_change while dialogs were open.
    verify_snapshot_unchanged(shared, &snapshot)?;

    atomic_write(&target_path, &bytes, true)?;

    let new_hash = sha256_hex(&bytes);
    let new_fp = fs::metadata(&target_path).ok().map(|m| file_fingerprint(&m));

    let mut s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
    let save_warning = if s.remember_recent(&target_str).is_err() {
        Some("文档已保存，但最近文件记录未能写入。可继续编辑；下次保存时将再次尝试。".to_string())
    } else {
        None
    };
    if let Some(d) = s.find_doc_mut(doc_id) {
        let unchanged_since_write = d.text == snapshot.text && d.generation == snapshot.generation;
        d.path = Some(target_str);
        d.preserve_missing = false;
        d.generation += 1;
        let written_text = if is_raw_text(&d.kind) {
            String::from_utf8_lossy(if d.bom && bytes.len() >= 3 {
                &bytes[3..]
            } else {
                &bytes
            })
            .to_string()
        } else {
            snapshot.text.clone()
        };
        if unchanged_since_write {
            d.text = written_text.clone();
            d.dirty = false;
        }
        if is_raw_text(&d.kind) && !d.read_only && d.eol_policy == "none" {
            d.eol_policy = detect_eol_policy(&written_text).to_string();
        }
        d.original = written_text;
        d.disk_hash = Some(new_hash);
        d.disk_fingerprint = new_fp;
    }
    s.external_candidates.remove(doc_id);
    s.schedule_recovery();
    update_window_title(app, &s);
    let updated = s
        .find_doc(doc_id)
        .cloned()
        .ok_or_else(|| "文档不存在".to_string())?;
    let mut safe = s.safe_doc(&updated);
    safe.save_warning = save_warning;
    Ok(serde_json::to_value(safe).map_err(|e| e.to_string())?)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UnsavedCloseChoice {
    Save,
    Discard,
    Cancel,
}

#[cfg(windows)]
fn prompt_unsaved_close_native(app: &AppHandle, detail: &str) -> UnsavedCloseChoice {
    #[repr(C, packed(1))]
    struct TaskDialogButton {
        n_button_id: i32,
        psz_button_text: *const u16,
    }

    #[repr(C, packed(1))]
    struct TaskDialogConfig {
        cb_size: u32,
        hwnd_parent: isize,
        h_instance: isize,
        dw_flags: u32,
        dw_common_buttons: u32,
        psz_window_title: *const u16,
        u1_main_icon: isize,
        psz_main_instruction: *const u16,
        psz_content: *const u16,
        c_buttons: u32,
        p_buttons: *const TaskDialogButton,
        n_default_button: i32,
        c_radio_buttons: u32,
        p_radio_buttons: *const TaskDialogButton,
        n_default_radio_button: i32,
        psz_verification_text: *const u16,
        psz_expanded_information: *const u16,
        psz_expanded_control_text: *const u16,
        psz_collapsed_control_text: *const u16,
        u2_footer_icon: isize,
        psz_footer: *const u16,
        pf_callback: isize,
        lp_callback_data: isize,
        cx_width: u32,
    }

    #[cfg(target_pointer_width = "64")]
    const _: () = assert!(std::mem::size_of::<TaskDialogButton>() == 12);
    #[cfg(target_pointer_width = "64")]
    const _: () = assert!(std::mem::size_of::<TaskDialogConfig>() == 160);

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(lp_lib_file_name: *const u16) -> isize;
        fn FreeLibrary(h_lib_module: isize) -> i32;
        fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> *const ();
    }

    struct ComctlModule(isize);
    impl Drop for ComctlModule {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe {
                    let _ = FreeLibrary(self.0);
                }
            }
        }
    }

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: isize, lp_text: *const u16, lp_caption: *const u16, u_type: u32) -> i32;
    }

    const IDCANCEL: i32 = 2;
    const IDYES: i32 = 6;
    const IDNO: i32 = 7;
    const TDF_ALLOW_DIALOG_CANCELLATION: u32 = 0x0008;
    const TD_WARNING_ICON: isize = 0xFFFF;
    const MB_YESNOCANCEL: u32 = 0x0000_0003;
    const MB_ICONWARNING: u32 = 0x0000_0030;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;

    fn wide_nul(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let hwnd_parent = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize)
        .unwrap_or(0);

    let title_w = wide_nul("关闭未保存文档");
    let instr_w = wide_nul(&format!("是否保存对“{}”的修改？", detail));
    let content_w = wide_nul("如果不保存，最近的修改将丢失。");
    let btn_save_w = wide_nul("保存(&S)");
    let btn_discard_w = wide_nul("不保存(&N)");
    let btn_cancel_w = wide_nul("取消");

    let buttons = [
        TaskDialogButton {
            n_button_id: IDYES,
            psz_button_text: btn_save_w.as_ptr(),
        },
        TaskDialogButton {
            n_button_id: IDNO,
            psz_button_text: btn_discard_w.as_ptr(),
        },
        TaskDialogButton {
            n_button_id: IDCANCEL,
            psz_button_text: btn_cancel_w.as_ptr(),
        },
    ];

    unsafe {
        let comctl = ComctlModule(LoadLibraryW(wide_nul("comctl32.dll").as_ptr()));
        if comctl.0 != 0 {
            let proc = GetProcAddress(comctl.0, b"TaskDialogIndirect\0".as_ptr());
            if !proc.is_null() {
                type TaskDialogIndirectFn = unsafe extern "system" fn(
                    *const TaskDialogConfig,
                    *mut i32,
                    *mut i32,
                    *mut i32,
                ) -> i32;
                let func: TaskDialogIndirectFn = std::mem::transmute(proc);
                let cfg = TaskDialogConfig {
                    cb_size: std::mem::size_of::<TaskDialogConfig>() as u32,
                    hwnd_parent,
                    h_instance: 0,
                    dw_flags: TDF_ALLOW_DIALOG_CANCELLATION,
                    dw_common_buttons: 0,
                    psz_window_title: title_w.as_ptr(),
                    u1_main_icon: TD_WARNING_ICON,
                    psz_main_instruction: instr_w.as_ptr(),
                    psz_content: content_w.as_ptr(),
                    c_buttons: buttons.len() as u32,
                    p_buttons: buttons.as_ptr(),
                    n_default_button: IDYES,
                    c_radio_buttons: 0,
                    p_radio_buttons: std::ptr::null(),
                    n_default_radio_button: 0,
                    psz_verification_text: std::ptr::null(),
                    psz_expanded_information: std::ptr::null(),
                    psz_expanded_control_text: std::ptr::null(),
                    psz_collapsed_control_text: std::ptr::null(),
                    u2_footer_icon: 0,
                    psz_footer: std::ptr::null(),
                    pf_callback: 0,
                    lp_callback_data: 0,
                    cx_width: 0,
                };
                let mut pressed: i32 = IDCANCEL;
                if func(&cfg, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut()) == 0 {
                    return match pressed {
                        IDYES => UnsavedCloseChoice::Save,
                        IDNO => UnsavedCloseChoice::Discard,
                        _ => UnsavedCloseChoice::Cancel,
                    };
                }
            }
        }

        let fallback_w = wide_nul(&format!(
            "文档“{}”有未保存修改。\n\n点击「是」保存并关闭；点击「否」不保存直接关闭；点击「取消」返回继续编辑。",
            detail
        ));
        match MessageBoxW(
            hwnd_parent,
            fallback_w.as_ptr(),
            title_w.as_ptr(),
            MB_YESNOCANCEL | MB_ICONWARNING | MB_SETFOREGROUND,
        ) {
            IDYES => UnsavedCloseChoice::Save,
            IDNO => UnsavedCloseChoice::Discard,
            _ => UnsavedCloseChoice::Cancel,
        }
    }
}

#[cfg(not(windows))]
fn prompt_unsaved_close_native(app: &AppHandle, detail: &str) -> UnsavedCloseChoice {
    let want_save = app
        .dialog()
        .message(format!(
            "文档“{}”有未保存修改。\n点击「保存并关闭」将先保存再关闭；点击「继续选择」可选择不保存或取消。",
            detail
        ))
        .title("关闭未保存文档")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "保存并关闭".to_string(),
            "继续选择".to_string(),
        ))
        .blocking_show();
    if want_save {
        return UnsavedCloseChoice::Save;
    }
    let discard = app
        .dialog()
        .message(format!("确认放弃“{}”的未保存修改并直接关闭？", detail))
        .title("放弃未保存修改")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "不保存并关闭".to_string(),
            "取消".to_string(),
        ))
        .blocking_show();
    if discard {
        UnsavedCloseChoice::Discard
    } else {
        UnsavedCloseChoice::Cancel
    }
}

fn may_leave_doc(app: &AppHandle, shared: &Arc<Mutex<AppState>>, doc_id: &str) -> Result<bool, String> {
    let doc = {
        let mut s = shared.lock().map_err(|_| "状态锁异常".to_string())?;
        let Some(d) = s.find_doc_mut(doc_id) else {
            return Ok(true);
        };
        if let Some(ref p) = d.path {
            if !d.preserve_missing && !Path::new(p).exists() {
                d.preserve_missing = true;
                s.schedule_recovery();
            }
        }
        s.find_doc(doc_id).cloned().unwrap()
    };
    if !doc.dirty && !doc.preserve_missing {
        return Ok(true);
    }
    let detail = doc.path.as_deref().unwrap_or("未命名文档");
    match prompt_unsaved_close_native(app, detail) {
        UnsavedCloseChoice::Save => {
            let saved = save_document_inner(app, shared, doc_id, false)?;
            Ok(!saved.is_null())
        }
        UnsavedCloseChoice::Discard => Ok(true),
        UnsavedCloseChoice::Cancel => Ok(false),
    }
}

#[tauri::command]
async fn mddoc_close_document(
    window: WebviewWindow,
    id: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        if s.find_doc(&id).is_none() {
            return Ok(Value::Null);
        }
        s.busy = true;
    }

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        if !may_leave_doc(&app_clone, &shared_arc, &id)? {
            let s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            return Ok(json!({ "canceled": true, "tabs": s.tab_list() }));
        }
        let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
        let idx = s.documents.iter().position(|d| d.id == id);
        if let Some(pos) = idx {
            s.documents.remove(pos);
            s.external_candidates.remove(&id);
            s.finished_reloads.remove(&id);
            if s.active_id == id {
                if s.documents.is_empty() {
                    let fresh = DocumentRecord::empty();
                    let fid = fresh.id.clone();
                    s.documents.push(fresh);
                    s.active_id = fid;
                } else {
                    let next_pos = pos.min(s.documents.len() - 1);
                    s.active_id = s.documents[next_pos].id.clone();
                }
            }
        }
        s.schedule_recovery();
        update_window_title(&app_clone, &s);
        let doc = s.active_doc().clone();
        Ok(serde_json::to_value(s.safe_doc(&doc)).map_err(|e| e.to_string())?)
    })
    .await
    .map_err(|e| format!("关闭标签异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
async fn mddoc_close_other_documents(
    window: WebviewWindow,
    id: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let other_ids: Vec<String> = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        if s.find_doc(&id).is_none() {
            return Err("文档标签已关闭。".to_string());
        }
        s.busy = true;
        s.documents
            .iter()
            .filter(|d| d.id != id)
            .map(|d| d.id.clone())
            .collect()
    };

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let mut closed_ids = Vec::new();
        let mut canceled = false;
        for oid in other_ids {
            if !may_leave_doc(&app_clone, &shared_arc, &oid)? {
                canceled = true;
                break;
            }
            let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            s.documents.retain(|d| d.id != oid);
            s.external_candidates.remove(&oid);
            s.finished_reloads.remove(&oid);
            closed_ids.push(oid);
        }
        let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
        if !closed_ids.is_empty() {
            s.active_id = id;
            s.schedule_recovery();
            update_window_title(&app_clone, &s);
        }
        let doc = s.active_doc().clone();
        let mut val = serde_json::to_value(s.safe_doc(&doc)).map_err(|e| e.to_string())?;
        if let Some(obj) = val.as_object_mut() {
            obj.insert("closedIds".to_string(), json!(closed_ids));
            obj.insert("canceled".to_string(), json!(canceled));
        }
        Ok(val)
    })
    .await
    .map_err(|e| format!("关闭其他标签异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
async fn mddoc_close_ready(
    window: WebviewWindow,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let dirty_ids: Vec<String> = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if !s.close_requested {
            return Ok(json!({ "canceled": true }));
        }
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        s.busy = true;
        let active = s.active_id.clone();
        let mut ordered = Vec::new();
        if let Some(a) = s.find_doc(&active) {
            if a.dirty || a.preserve_missing {
                ordered.push(a.id.clone());
            }
        }
        for d in &s.documents {
            if d.id != active && (d.dirty || d.preserve_missing) {
                ordered.push(d.id.clone());
            }
        }
        ordered
    };

    let shared_arc = shared.0.clone();
    let rec_io_lock = shared.1.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        for id in dirty_ids {
            if !may_leave_doc(&app_clone, &shared_arc, &id)? {
                let _io_guard = rec_io_lock.lock().map_err(|_| "恢复写盘锁异常".to_string())?;
                let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
                s.close_requested = false;
                s.busy = false;
                let _ = flush_recovery_now_sync(&mut s);
                return Ok(json!({
                    "canceled": true,
                    "tabs": s.tab_list(),
                    "documents": s.all_safe_docs(),
                }));
            }
        }

        // P1-2 fix: serialize against off-lock background recovery writer so recovery.json
        // can never be resurrected after deletion during shutdown.
        let _io_guard = rec_io_lock.lock().map_err(|_| "恢复写盘锁异常".to_string())?;
        let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
        let rec_file = s.recovery_file();
        if rec_file.exists() {
            if let Err(e) = fs::remove_file(&rec_file) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    s.close_requested = false;
                    s.busy = false;
                    return Err(format!("无法清理恢复草稿文件，已取消退出：{}", e));
                }
            }
        }
        s.closing = true;
        let _ = s.save_prefs();
        drop(s);
        drop(_io_guard);

        if let Some(win) = app_clone.get_webview_window("main") {
            let _ = win.destroy();
        }
        app_clone.exit(0);
        Ok(json!({ "closed": true }))
    })
    .await
    .map_err(|e| format!("退出任务异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        if !s.closing {
            s.busy = false;
            s.close_requested = false;
        }
    }
    res
}

#[tauri::command]
fn mddoc_close_cancel(
    window: WebviewWindow,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    if let Ok(mut s) = shared.0.lock() {
        s.close_requested = false;
    }
    Ok(true)
}

#[tauri::command]
fn mddoc_tab_context_menu(
    window: WebviewWindow,
    id: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    let (has_path, multi) = {
        let s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        let Some(d) = s.find_doc(&id) else {
            return Ok(false);
        };
        (d.path.is_some(), s.documents.len() > 1)
    };
    let mi_close = MenuItem::with_id(&app, format!("tabctx:close:{}", id), "关闭标签", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let mi_others = MenuItem::with_id(&app, format!("tabctx:close-others:{}", id), "关闭其他标签", multi, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let mi_copy = MenuItem::with_id(&app, format!("tabctx:copy-path:{}", id), "复制文件路径", has_path, None::<&str>)
        .map_err(|e| e.to_string())?;
    let mi_reveal = MenuItem::with_id(&app, format!("tabctx:reveal:{}", id), "在资源管理器中显示", has_path, None::<&str>)
        .map_err(|e| e.to_string())?;
    let popup = Menu::with_items(&app, &[&mi_close, &mi_others, &sep, &mi_copy, &mi_reveal])
        .map_err(|e| e.to_string())?;
    window.popup_menu(&popup).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn mddoc_has_pending_launch(
    window: WebviewWindow,
    shared: tauri::State<'_, SharedState>,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    Ok(shared
        .0
        .lock()
        .map(|s| !s.launch_queue.is_empty() || s.launch_notice.is_some())
        .unwrap_or(false))
}

#[tauri::command]
fn mddoc_open_launch(
    window: WebviewWindow,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if s.busy || !s.reservations.is_empty() || s.close_requested || s.closing {
        return Ok(json!({ "busy": true }));
    }
    let next = s.launch_queue.pop_front();
    let notice = s.launch_notice.take();
    if next.is_none() && notice.is_none() {
        return Ok(Value::Null);
    }
    let mut errors = Vec::new();
    if let Some(n) = notice {
        errors.push(n);
    }
    let mut safe_doc: Option<SafeDocument> = None;
    if let Some(file) = next {
        match s.load_file(&file) {
            Ok(doc) => {
                update_window_title(&app, &s);
                safe_doc = Some(doc);
            }
            Err(e) => {
                let base = Path::new(&file)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&file);
                errors.push(format!("{}: {}", base, e));
            }
        }
    }
    Ok(json!({
        "document": safe_doc,
        "errors": errors,
        "pending": !s.launch_queue.is_empty(),
    }))
}

#[tauri::command]
fn mddoc_open_dropped(
    window: WebviewWindow,
    token: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if s.busy || !s.reservations.is_empty() {
        return Ok(json!({ "busy": true }));
    }
    let Some(drop) = s.take_pending_drop(&token) else {
        return Err("拖入文件已失效，请重新拖入。".to_string());
    };
    if drop.expires < Instant::now() {
        return Err("拖入文件已失效，请重新拖入。".to_string());
    }
    if drop.paths.is_empty() || drop.paths.len() > 20 {
        return Err("每次最多拖入 20 个文档。".to_string());
    }
    let mut errors = Vec::new();
    for file in drop.paths {
        if !is_valid_dropped_file(&file) {
            errors.push(format!("{}: 仅支持本地 Markdown / TXT / C / H / JSON 文件。", file));
            continue;
        }
        if let Err(e) = s.load_file(&file) {
            let base = Path::new(&file)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&file);
            errors.push(format!("{}: {}", base, e));
        }
    }
    update_window_title(&app, &s);
    let doc = s.active_doc().clone();
    let safe = s.safe_doc(&doc);
    Ok(json!({ "document": safe, "errors": errors }))
}

#[tauri::command]
async fn mddoc_external_prepare(
    window: WebviewWindow,
    id: String,
    generation: u64,
    version: u64,
    discard: bool,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let (doc_snap, cand) = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() || s.close_requested {
            return Ok(json!({ "busy": true }));
        }
        let Some(d) = s.find_doc(&id).cloned() else {
            return Ok(json!({ "stale": true }));
        };
        let Some(c) = s.external_candidates.get(&id).cloned() else {
            return Ok(json!({ "stale": true }));
        };
        if d.generation != generation || c.version != version || c.status != "changed" {
            return Ok(json!({ "stale": true }));
        }
        if c.hash == d.disk_hash {
            return Ok(json!({ "stale": true }));
        }
        if c.kind != d.kind {
            return Err("外部文件类型改变，已保留当前内容。".to_string());
        }
        let cand_len = c.text.as_deref().map(|t| t.len()).unwrap_or(0);
        if s.session_bytes(0, Some(&id), cand_len) > MAX_SESSION {
            return Err("重新加载会超过 48 MiB 会话容量，已保留当前内容。".to_string());
        }
        if d.dirty && !discard {
            return Ok(json!({ "dirty": true }));
        }
        s.busy = true;
        (d, c)
    };

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        if doc_snap.dirty {
            let ok = app_clone
                .dialog()
                .message("这会丢弃此标签的未保存修改和撤销历史。")
                .title("重新加载磁盘内容")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "丢弃修改并重新加载".to_string(),
                    "取消".to_string(),
                ))
                .blocking_show();
            if !ok {
                return Ok(json!({ "canceled": true }));
            }
        }
        let path_str = doc_snap.path.as_deref().ok_or_else(|| "文档无磁盘路径".to_string())?;
        if disk_state(Path::new(path_str))? != cand.hash {
            return Ok(json!({ "stale": true }));
        }
        // P1-4 fix: Re-verify document, generation and candidate version after dialog returns.
        let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
        let still_valid = s
            .find_doc(&id)
            .map(|d| d.path == doc_snap.path && d.generation == generation)
            .unwrap_or(false)
            && s.external_candidates.get(&id).map(|c| c.version) == Some(version);
        if !still_valid {
            return Ok(json!({ "stale": true }));
        }

        let token = Uuid::new_v4().to_string();
        let new_text = cand.text.clone().unwrap_or_default();
        let replacement = DocumentRecord {
            id: doc_snap.id.clone(),
            generation: generation + 1,
            path: doc_snap.path.clone(),
            text: new_text.clone(),
            original: new_text,
            dirty: false,
            bom: cand.bom,
            eol: cand.eol.clone(),
            disk_hash: cand.hash.clone(),
            disk_fingerprint: cand.fingerprint.clone(),
            preserve_missing: false,
            kind: cand.kind.clone(),
            extension: document_extension(&cand.kind).to_string(),
            eol_policy: cand.eol_policy.clone(),
            read_only: cand.read_only,
            read_only_reason: cand.read_only_reason.clone(),
        };
        let safe = s.safe_doc(&replacement);
        s.reservations.insert(
            id.clone(),
            ExternalReservation {
                token: token.clone(),
                path: path_str.to_string(),
                generation,
                replacement,
            },
        );
        Ok(json!({ "token": token, "document": safe }))
    })
    .await
    .map_err(|e| format!("外部重载准备异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
fn mddoc_external_finish(
    window: WebviewWindow,
    id: String,
    token: String,
    applied: bool,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
    if let Some(prior) = s.finished_reloads.get(&id).cloned() {
        if prior.token == token && applied {
            if let Some(cur) = s.find_doc(&id).cloned() {
                if cur.generation == prior.generation {
                    return Ok(serde_json::to_value(s.safe_doc(&cur)).map_err(|e| e.to_string())?);
                }
            }
        }
    }
    let Some(res) = s.reservations.get(&id).cloned() else {
        return Ok(json!({ "stale": true }));
    };
    let valid = s
        .find_doc(&id)
        .map(|d| d.path.as_deref() == Some(res.path.as_str()) && d.generation == res.generation)
        .unwrap_or(false);
    if res.token != token || !valid {
        return Ok(json!({ "stale": true }));
    }
    s.reservations.remove(&id);
    if !applied {
        return Ok(json!({ "canceled": true }));
    }
    let next_gen = res.replacement.generation;
    if let Some(d) = s.find_doc_mut(&id) {
        *d = res.replacement;
    }
    s.external_candidates.remove(&id);
    s.finished_reloads.insert(
        id.clone(),
        FinishedReload {
            token,
            generation: next_gen,
        },
    );
    s.schedule_recovery();
    update_window_title(&app, &s);
    let cur = s
        .find_doc(&id)
        .cloned()
        .ok_or_else(|| "文档不存在".to_string())?;
    Ok(serde_json::to_value(s.safe_doc(&cur)).map_err(|e| e.to_string())?)
}

#[derive(Deserialize)]
struct ImageUploadItem {
    name: String,
    #[serde(default)]
    base64: Option<String>,
    #[serde(default)]
    bytes: Option<Vec<u8>>,
}

#[derive(Serialize)]
struct WrittenImage {
    markdown: String,
    path: String,
}

fn write_image_for_doc(doc: &DocumentRecord, bytes: &[u8], name: &str) -> Result<WrittenImage, String> {
    if is_raw_text(&doc.kind) {
        return Err("TXT / C / H / JSON 文档不支持插入图片。".to_string());
    }
    let doc_path = doc
        .path
        .as_deref()
        .ok_or_else(|| "请先保存文档，再粘贴或插入图片。".to_string())?;
    if bytes.len() > MAX_IMAGE {
        return Err("单张图片不能超过 24 MB。".to_string());
    }
    let img = image::load_from_memory(bytes)
        .map_err(|_| "仅支持 PNG、JPEG、GIF、WebP、BMP 等普通图片。".to_string())?;
    let mut png_bytes = std::io::Cursor::new(Vec::new());
    img.write_to(&mut png_bytes, image::ImageFormat::Png)
        .map_err(|_| "图片转码 PNG 失败。".to_string())?;

    let parent = Path::new(doc_path)
        .parent()
        .ok_or_else(|| "文档目录无效。".to_string())?;
    let stem = Path::new(doc_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("document");
    let folder = parent.join(format!("{}.assets", stem));
    fs::create_dir_all(&folder).map_err(|e| format!("无法创建附件目录：{}", e))?;
    let real_parent = strip_verbatim(&fs::canonicalize(parent).map_err(|_| "文档目录无效。".to_string())?);
    let real_folder = strip_verbatim(&fs::canonicalize(&folder).map_err(|_| "附件目录无效。".to_string())?);
    if !inside(&real_parent, &real_folder) {
        return Err("附件目录指向文档目录之外，已停止写入。".to_string());
    }
    let ts = chrono::Utc::now().timestamp_millis();
    let tag = &Uuid::new_v4().simple().to_string()[..8];
    let file = real_folder.join(format!("{}-{}.png", ts, tag));
    atomic_write(&file, &png_bytes.into_inner(), false)?;

    let rel_path = file
        .strip_prefix(&real_parent)
        .map_err(|_| "附件路径不在文档目录内，已拒绝插入。".to_string())?;
    let rel = rel_path
        .components()
        .map(|c| {
            utf8_percent_encode(&c.as_os_str().to_string_lossy(), PORTABLE_PATH_ENCODE_SET)
                .to_string()
        })
        .collect::<Vec<_>>()
        .join("/");
    let clean_alt: String = name
        .chars()
        .filter(|c| !matches!(c, '[' | ']' | '\r' | '\n'))
        .take(100)
        .collect();
    let alt = if clean_alt.is_empty() {
        "图片".to_string()
    } else {
        clean_alt
    };
    Ok(WrittenImage {
        markdown: format!("![{}]({})", alt, rel),
        path: file.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn mddoc_import_dropped_images(
    window: WebviewWindow,
    token: String,
    id: Option<String>,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let (doc, paths) = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!([]));
        }
        let Some(drop) = s.take_pending_drop(&token) else {
            return Err("拖入图片已失效，请重新拖入。".to_string());
        };
        if drop.expires < Instant::now() {
            return Err("拖入图片已失效，请重新拖入。".to_string());
        }
        let target_id = id.unwrap_or_else(|| s.active_id.clone());
        if target_id != s.active_id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        let doc = s.active_doc().clone();
        if is_raw_text(&doc.kind) {
            return Err("TXT / C / H / JSON 文档不支持插入图片。".to_string());
        }
        if doc.path.is_none() {
            return Err("请先保存文档，再粘贴或插入图片。".to_string());
        }
        s.busy = true;
        (doc, drop.paths)
    };

    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let mut results = Vec::new();
        let mut total = 0usize;
        for p in paths.into_iter().take(20) {
            if !is_valid_dropped_image(&p) {
                continue;
            }
            let pb = PathBuf::from(&p);
            let meta = fs::metadata(&pb).map_err(|e| format!("无法读取图片：{}", e))?;
            if !meta.is_file() {
                continue;
            }
            let len = meta.len() as usize;
            if len > MAX_IMAGE {
                return Err("单张图片不能超过 24 MB。".to_string());
            }
            total = total.saturating_add(len);
            if total > MAX_BATCH_IMAGE_BYTES {
                return Err("单次拖入图片总大小不能超过 64 MB。".to_string());
            }
            let bytes = fs::read(&pb).map_err(|e| format!("无法读取图片：{}", e))?;
            let stem = pb
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("image");
            results.push(write_image_for_doc(&doc, &bytes, stem)?);
        }
        serde_json::to_value(results).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("拖入图片导入任务异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

fn is_valid_dropped_image(path: &str) -> bool {
    if path.starts_with("\\\\") || path.starts_with("//") || !Path::new(path).is_absolute() {
        return false;
    }
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp")
}

#[tauri::command]
async fn mddoc_import_images(
    window: WebviewWindow,
    items: Vec<ImageUploadItem>,
    id: Option<String>,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let doc = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        let target_id = id.unwrap_or_else(|| s.active_id.clone());
        if target_id != s.active_id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        let d = s.active_doc().clone();
        if is_raw_text(&d.kind) {
            return Err("TXT / C / H / JSON 文档不支持插入图片。".to_string());
        }
        if items.len() > 20 {
            return Err("每次最多插入 20 张图片。".to_string());
        }
        s.busy = true;
        d
    };

    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let mut total = 0usize;
        let mut out = Vec::with_capacity(items.len());
        for item in items {
            let raw = if let Some(b64) = item.base64 {
                if b64.len() > MAX_IMAGE * 4 / 3 + 16 {
                    return Err("单张图片不能超过 24 MB。".to_string());
                }
                base64::engine::general_purpose::STANDARD
                    .decode(&b64)
                    .map_err(|_| "图片数据编码无效。".to_string())?
            } else if let Some(bytes) = item.bytes {
                bytes
            } else {
                return Err("图片数据无效。".to_string());
            };
            total = total.saturating_add(raw.len());
            if total > MAX_BATCH_IMAGE_BYTES {
                return Err("单次批量插入图片总大小不能超过 64 MB。".to_string());
            }
            out.push(write_image_for_doc(&doc, &raw, &item.name)?);
        }
        Ok(serde_json::to_value(out).map_err(|e| e.to_string())?)
    })
    .await
    .map_err(|e| format!("图片导入异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
async fn mddoc_choose_images(
    window: WebviewWindow,
    id: Option<String>,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let doc = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        let target_id = id.unwrap_or_else(|| s.active_id.clone());
        if target_id != s.active_id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        let d = s.active_doc().clone();
        if is_raw_text(&d.kind) {
            return Err("TXT / C / H / JSON 文档不支持插入图片。".to_string());
        }
        if d.path.is_none() {
            return Err("请先保存文档，再插入图片。".to_string());
        }
        s.busy = true;
        d
    };

    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let picked = app_clone
            .dialog()
            .file()
            .set_title("插入本地图片")
            .add_filter("图片", &["png", "jpg", "jpeg", "webp", "gif", "bmp"])
            .blocking_pick_files();
        let Some(files) = picked else {
            return Ok(json!([]));
        };
        let mut out = Vec::new();
        for fp in files.into_iter().take(20) {
            let pb = fp.into_path().map_err(|e| format!("无效路径：{}", e))?;
            let meta = fs::metadata(&pb).map_err(|e| format!("无法读取图片：{}", e))?;
            if !meta.is_file() {
                return Err("不能插入文件夹。".to_string());
            }
            if meta.len() as usize > MAX_IMAGE {
                return Err("单张图片不能超过 24 MB。".to_string());
            }
            let bytes = fs::read(&pb).map_err(|e| format!("无法读取图片：{}", e))?;
            let name = pb.file_name().and_then(|n| n.to_str()).unwrap_or("图片");
            out.push(write_image_for_doc(&doc, &bytes, name)?);
        }
        Ok(serde_json::to_value(out).map_err(|e| e.to_string())?)
    })
    .await
    .map_err(|e| format!("选择图片异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
async fn mddoc_copy_document(
    window: WebviewWindow,
    id: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let snapshot = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        if s.active_id != id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        let d = s.active_doc().clone();
        if is_raw_text(&d.kind) {
            return Err("TXT / C / H / JSON 文档不支持复制文档和图片。".to_string());
        }
        s.busy = true;
        d
    };

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let plan = prepare_copy(
            snapshot.path.as_deref(),
            &snapshot.text,
            snapshot.bom,
            &snapshot.eol,
        )?;
        let picked = app_clone
            .dialog()
            .file()
            .set_title("复制文档和图片：选择存放新副本文件夹的位置")
            .blocking_pick_folder();
        let Some(folder) = picked else {
            return Ok(Value::Null);
        };
        let parent_dir = folder.into_path().map_err(|e| format!("无效目录：{}", e))?;
        {
            let s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            let cur = s.active_doc();
            if cur.id != snapshot.id
                || cur.path != snapshot.path
                || cur.text != snapshot.text
                || cur.bom != snapshot.bom
                || cur.eol != snapshot.eol
            {
                return Err("文档在复制时发生改变，请重试。".to_string());
            }
        }
        let result: CopyResult = write_copy(&plan, &parent_dir)?;
        Ok(serde_json::to_value(result).map_err(|e| e.to_string())?)
    })
    .await
    .map_err(|e| format!("复制文档异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
fn mddoc_help(window: WebviewWindow, kind: String, app: AppHandle) -> Result<Value, String> {
    ensure_main_window(&window)?;
    match kind.as_str() {
        "about" => {
            let ver = app.package_info().version.to_string();
            Ok(json!({
                "title": "关于 MdDoc",
                "text": format!(
                    "MdDoc {} (Rust / Tauri 2)\n作者：pang hui\n\nWindows 本地 Markdown 编辑器\n离线编辑 · 即时渲染与源码 · 本地图片 · PDF / Word / HTML / PNG 导出\n\n原创代码与文档采用 MIT 许可证。第三方组件遵守各自许可证。\nMdDoc 是独立应用，与 Typora 无关联。\n\n帮助内容随应用提供，无需网络；升级记录不代表自动更新检查。",
                    ver
                )
            }))
        }
        "changelog" => Ok(json!({
            "title": "升级记录",
            "text": HELP_CHANGELOG,
        })),
        "licenses" => {
            let mut dec = GzDecoder::new(HELP_LICENSES_GZ);
            let mut raw = String::new();
            dec.read_to_string(&mut raw)
                .map_err(|e| format!("无法解压离线许可数据：{}", e))?;
            let data: Value =
                serde_json::from_str(&raw).map_err(|e| format!("许可数据格式无效：{}", e))?;
            Ok(json!({
                "title": "开源许可",
                "sections": data.get("licenses").cloned().unwrap_or(json!([])),
            }))
        }
        _ => Err("Invalid help topic".to_string()),
    }
}

#[tauri::command]
async fn mddoc_open_link(
    window: WebviewWindow,
    url: String,
    app: AppHandle,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    if url.len() > 4096 {
        return Ok(false);
    }
    let parsed = match url::Url::parse(&url) {
        Ok(u) => u,
        Err(_) => return Ok(false),
    };
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Ok(false);
    }
    let href = parsed.as_str().to_string();
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let confirmed = app_clone
            .dialog()
            .message(format!("在系统浏览器中打开这个链接？\n\n{}", href))
            .title("打开外部链接")
            .kind(MessageDialogKind::Info)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "打开".to_string(),
                "取消".to_string(),
            ))
            .blocking_show();
        if confirmed {
            open::that(&href).map_err(|e| format!("无法打开系统浏览器：{}", e))?;
            return Ok(true);
        }
        Ok(false)
    })
    .await
    .map_err(|e| format!("打开链接异常：{}", e))?
}

#[tauri::command]
async fn mddoc_open_rendered_link(
    window: WebviewWindow,
    id: String,
    generation: u64,
    href: String,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    if href.is_empty() || href.len() > 4096 {
        return Err("链接操作无效，请重新点击。".to_string());
    }
    let origin = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        if s.close_requested || s.closing || s.active_id != id {
            return Err("文档状态已变化，请重新点击链接。".to_string());
        }
        let d = s.active_doc().clone();
        if d.kind != "markdown" || d.generation != generation {
            return Err("文档状态已变化，请重新点击链接。".to_string());
        }
        // P0-3 fix: Authoritative server-side verification that href truly exists in the document text.
        if !document_contains_link_href(&d.text, &href) {
            return Err("链接不在当前文档内容中，已拒绝打开。".to_string());
        }
        s.busy = true;
        d
    };

    let shared_arc = shared.0.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let low = href.to_ascii_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") {
            let parsed = url::Url::parse(&href).map_err(|_| "链接地址无效，未打开。".to_string())?;
            if parsed.host_str().is_none()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
            {
                return Err("链接地址不明确，或含有登录凭据，未打开。".to_string());
            }
            let confirmed = app_clone
                .dialog()
                .message(format!("在系统浏览器中打开这个链接？\n\n{}", parsed.as_str()))
                .title("打开外部链接")
                .kind(MessageDialogKind::Info)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "打开".to_string(),
                    "取消".to_string(),
                ))
                .blocking_show();
            if confirmed {
                open::that(parsed.as_str()).map_err(|e| format!("无法打开系统浏览器：{}", e))?;
            }
            return Ok(Value::Null);
        }

        let resolved = resolve_local_link(origin.path.as_deref(), &href)?;
        if resolved.kind == LocalLinkKind::Markdown {
            // Defense-in-depth: if link only exists in unsaved in-memory edits (not in original disk text),
            // require user confirmation before reading another Markdown file in the workspace.
            if !document_contains_link_href(&origin.original, &href) {
                let ok = app_clone
                    .dialog()
                    .message(format!(
                        "确认打开尚未保存的新增本地链接？\n\n{}",
                        resolved.target.display()
                    ))
                    .title("打开本地文档链接")
                    .kind(MessageDialogKind::Info)
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        "打开".to_string(),
                        "取消".to_string(),
                    ))
                    .blocking_show();
                if !ok {
                    return Ok(Value::Null);
                }
            }
            let mut s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            let safe = s.load_file(&resolved.target.to_string_lossy())?;
            update_window_title(&app_clone, &s);
            return Ok(serde_json::to_value(safe).map_err(|e| e.to_string())?);
        }

        let confirmed = app_clone
            .dialog()
            .message(format!(
                "在系统浏览器中打开此本地 HTML 文件？\n\n{}\n\n该文件可能包含脚本或联网资源，请仅打开可信报告。",
                resolved.target.display()
            ))
            .title("打开本地 HTML 报告")
            .kind(MessageDialogKind::Info)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "打开".to_string(),
                "取消".to_string(),
            ))
            .blocking_show();
        if !confirmed {
            return Ok(Value::Null);
        }
        {
            let s = shared_arc.lock().map_err(|_| "状态锁异常".to_string())?;
            if s.close_requested
                || s.closing
                || s.active_id != origin.id
                || s.active_doc().generation != generation
            {
                return Err("链接目标或文档状态已变化，请重新点击。".to_string());
            }
        }
        let recheck = resolve_local_link(origin.path.as_deref(), &href)?;
        if recheck.target != resolved.target {
            return Err("链接目标或文档状态已变化，请重新点击。".to_string());
        }
        let file_url = url::Url::from_file_path(&resolved.target)
            .map_err(|_| "本地文件路径无法转为 URL。".to_string())?;
        open::that(file_url.as_str()).map_err(|e| format!("无法打开本地 HTML：{}", e))?;
        Ok(Value::Null)
    })
    .await
    .map_err(|e| format!("打开链接异常：{}", e))?;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

#[tauri::command]
async fn mddoc_export(
    window: WebviewWindow,
    kind: String,
    payload: ExportPayload,
    id: Option<String>,
    app: AppHandle,
    shared: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    if !matches!(kind.as_str(), "pdf" | "html" | "png" | "docx") {
        return Err("不支持的导出格式。".to_string());
    }
    let (doc, pdf_landscape, pdf_page_numbers, webview_dir) = {
        let mut s = shared.0.lock().map_err(|_| "状态锁异常".to_string())?;
        if s.busy || !s.reservations.is_empty() {
            return Ok(json!({ "busy": true }));
        }
        let target_id = id.unwrap_or_else(|| s.active_id.clone());
        if target_id != s.active_id {
            return Err("文档已切换，请重试当前操作。".to_string());
        }
        let d = s.active_doc().clone();
        if is_raw_text(&d.kind) {
            return Err("TXT / C / H / JSON 文档不支持 Markdown 导出。".to_string());
        }
        s.busy = true;
        (
            d,
            s.prefs.pdf_landscape,
            s.prefs.pdf_page_numbers,
            s.webview_data_dir(),
        )
    };

    let res = async {
        let default_stem = doc
            .path
            .as_deref()
            .and_then(|p| Path::new(p).file_stem())
            .and_then(|s| s.to_str())
            .unwrap_or("文档")
            .to_string();
        let default_name = format!("{}.{}", default_stem, kind);
        let doc_dir = doc
            .path
            .as_deref()
            .and_then(|p| Path::new(p).parent())
            .map(|p| p.to_path_buf());
        let app_for_dlg = app.clone();
        let kind_for_dlg = kind.clone();
        let chosen = tokio::task::spawn_blocking(move || {
            let mut builder = app_for_dlg
                .dialog()
                .file()
                .set_title(&format!("导出 {}", kind_for_dlg.to_ascii_uppercase()))
                .set_file_name(&default_name)
                .add_filter(&kind_for_dlg.to_ascii_uppercase(), &[kind_for_dlg.as_str()]);
            if let Some(dir) = doc_dir {
                builder = builder.set_directory(dir);
            }
            builder.blocking_save_file()
        })
        .await
        .map_err(|e| format!("导出对话框异常：{}", e))?;

        let Some(chosen) = chosen else {
            return Ok(Value::Null);
        };
        let target = chosen.into_path().map_err(|e| format!("路径无效：{}", e))?;
        let title = resolve_export_title(payload.title.as_deref(), doc.path.as_deref());

        match kind.as_str() {
            "html" => {
                let t = target.clone();
                let title_c = title.clone();
                let p = payload.clone();
                tokio::task::spawn_blocking(move || export_html_file(&t, &title_c, &p))
                    .await
                    .map_err(|e| format!("HTML 导出任务异常：{}", e))??;
            }
            "docx" => {
                let t = target.clone();
                let text_c = doc.text.clone();
                let doc_path_c = doc.path.clone();
                let title_c = title.clone();
                tokio::task::spawn_blocking(move || {
                    export_docx_file(&t, &text_c, doc_path_c.as_deref(), &title_c)
                })
                .await
                .map_err(|e| format!("Word 导出任务异常：{}", e))??;
            }
            "pdf" | "png" => {
                export_rendered_file(
                    &app,
                    &kind,
                    &target,
                    &title,
                    &payload,
                    pdf_landscape,
                    pdf_page_numbers,
                    Some(webview_dir),
                )
                .await?
            }
            _ => unreachable!(),
        }
        Ok(json!(target.to_string_lossy()))
    }
    .await;

    if let Ok(mut s) = shared.0.lock() {
        s.busy = false;
    }
    res
}

// =========================================================================
// Native Menu & App Setup
// =========================================================================

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let export_sub = Submenu::with_items(
        app,
        "导出",
        true,
        &[
            &MenuItem::with_id(app, "cmd:export-pdf", "PDF…", true, Some("CmdOrCtrl+P"))?,
            &MenuItem::with_id(app, "cmd:export-docx", "Word…", true, None::<&str>)?,
            &MenuItem::with_id(app, "cmd:export-html", "HTML…", true, None::<&str>)?,
            &MenuItem::with_id(app, "cmd:export-png", "PNG…", true, None::<&str>)?,
        ],
    )?;

    let file_menu = Submenu::with_items(
        app,
        "文件(&F)",
        true,
        &[
            &MenuItem::with_id(app, "cmd:new", "新建", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(app, "cmd:open", "打开…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, "cmd:close-tab", "关闭标签", true, Some("CmdOrCtrl+W"))?,
            &MenuItem::with_id(app, "cmd:close-other-tabs", "关闭其他标签", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:save", "保存", true, Some("CmdOrCtrl+S"))?,
            &MenuItem::with_id(app, "cmd:save-as", "另存为…", true, Some("CmdOrCtrl+Shift+S"))?,
            &MenuItem::with_id(app, "cmd:copy-document", "复制文档和图片…", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &export_sub,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:quit", "退出", true, Some("Alt+F4"))?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "编辑(&E)",
        true,
        &[
            &MenuItem::with_id(app, "cmd:undo", "撤销", true, Some("CmdOrCtrl+Z"))?,
            &MenuItem::with_id(app, "cmd:redo", "重做", true, Some("CmdOrCtrl+Shift+Z"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("剪切"))?,
            &PredefinedMenuItem::copy(app, Some("复制"))?,
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
            &PredefinedMenuItem::select_all(app, Some("全选"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:find", "查找…", true, Some("CmdOrCtrl+F"))?,
            &MenuItem::with_id(app, "cmd:replace", "替换…", true, Some("CmdOrCtrl+Alt+F"))?,
            &MenuItem::with_id(app, "cmd:goto-line", "跳转到行…", true, Some("CmdOrCtrl+G"))?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "视图(&V)",
        true,
        &[
            &MenuItem::with_id(app, "cmd:palette", "命令面板…", true, Some("CmdOrCtrl+Shift+P"))?,
            &MenuItem::with_id(app, "cmd:jump-heading", "跳转到标题…", true, Some("CmdOrCtrl+Shift+O"))?,
            &MenuItem::with_id(app, "cmd:switch-document", "快速切换文档…", true, Some("CmdOrCtrl+Alt+O"))?,
            &MenuItem::with_id(app, "cmd:next-tab", "下一个标签", true, Some("Ctrl+Tab"))?,
            &MenuItem::with_id(app, "cmd:previous-tab", "上一个标签", true, Some("Ctrl+Shift+Tab"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:source", "切换源码 / 即时渲染", true, Some("CmdOrCtrl+/"))?,
            &MenuItem::with_id(app, "cmd:focus", "专注模式", true, Some("F8"))?,
            &MenuItem::with_id(app, "cmd:toggle-sidebar", "显示 / 隐藏侧边栏", true, Some("CmdOrCtrl+Alt+B"))?,
            &MenuItem::with_id(app, "cmd:toggle-header", "折叠 / 展开顶部栏", true, Some("CmdOrCtrl+Alt+H"))?,
            &MenuItem::with_id(app, "cmd:theme", "切换浅色 / 深色主题", true, None::<&str>)?,
        ],
    )?;

    let help_menu = Submenu::with_items(
        app,
        "帮助(&H)",
        true,
        &[
            &MenuItem::with_id(app, "cmd:help-changelog", "升级记录", true, None::<&str>)?,
            &MenuItem::with_id(app, "cmd:help-licenses", "开源许可", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:help-about", "关于 MdDoc", true, None::<&str>)?,
        ],
    )?;

    Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu, &help_menu])
}

fn handle_menu_event(app: &AppHandle, id: &str, shared: &Arc<Mutex<AppState>>) {
    if id == "cmd:quit" {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.close();
        }
        return;
    }
    if let Some(cmd) = id.strip_prefix("cmd:") {
        let _ = app.emit_to("main", "mddoc:command", cmd);
        return;
    }
    if let Some(rest) = id.strip_prefix("tabctx:") {
        let mut parts = rest.splitn(2, ':');
        let (Some(action), Some(doc_id)) = (parts.next(), parts.next()) else {
            return;
        };
        match action {
            "close" | "close-others" => {
                let _ = app.emit_to("main", "mddoc:tab-action", json!({ "action": action, "id": doc_id }));
            }
            "copy-path" => {
                if let Ok(s) = shared.lock() {
                    if let Some(path) = s.find_doc(doc_id).and_then(|d| d.path.as_deref()) {
                        if let Ok(mut cb) = arboard::Clipboard::new() {
                            let _ = cb.set_text(path.to_string());
                        }
                    }
                }
            }
            "reveal" => {
                if let Ok(s) = shared.lock() {
                    if let Some(path) = s.find_doc(doc_id).and_then(|d| d.path.as_deref()) {
                        #[cfg(windows)]
                        {
                            use std::os::windows::process::CommandExt;
                            if !path.contains(['"', '\0', '\r', '\n']) {
                                let _ = std::process::Command::new("explorer.exe")
                                    .raw_arg(format!("/select,\"{}\"", path))
                                    .spawn();
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

pub fn run() {
    let data_dir = resolve_data_dir();
    let args: Vec<String> = std::env::args().collect();
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let initial_files = parse_launch_files(&args, &cwd);
    let shared = Arc::new(Mutex::new(AppState::new(data_dir, initial_files)));
    let recovery_io_lock = Arc::new(Mutex::new(()));

    let shared_for_single = shared.clone();
    let shared_for_doc_proto = shared.clone();
    let shared_for_setup = shared.clone();
    let shared_for_menu = shared.clone();
    let rec_io_for_setup = recovery_io_lock.clone();

    let is_isolated_test = std::env::var("MDDOC_TEST_DATA")
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    if !is_isolated_test {
        builder = builder.plugin(tauri_plugin_single_instance::init(move |app, argv, cwd_str| {
            let files = parse_launch_files(&argv, Path::new(&cwd_str));
            if !files.is_empty() {
                if let Ok(mut s) = shared_for_single.lock() {
                    for f in files {
                        if s.launch_queue.len() < MAX_TABS {
                            s.launch_queue.push_back(f);
                        }
                    }
                }
                let _ = app.emit_to("main", "mddoc:command", "open-launch");
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }));
    }

    builder
        .manage(SharedState(shared.clone(), recovery_io_lock.clone()))
        .manage(ExportPageStore::default())
        // Strict per-document local image protocol: GET http://mddoc-doc.localhost/<doc-id>/<rel>
        .register_uri_scheme_protocol("mddoc-doc", move |_ctx, req| {
            let deny = |status: StatusCode, msg: &'static str| {
                HttpResponse::builder()
                    .status(status)
                    .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
                    .header("X-Content-Type-Options", "nosniff")
                    .body(msg.as_bytes().to_vec())
                    .unwrap()
            };
            if req.method() != Method::GET {
                return deny(StatusCode::METHOD_NOT_ALLOWED, "Method not allowed");
            }
            let uri_str = req.uri().to_string();
            let Ok(parsed) = url::Url::parse(&uri_str) else {
                return deny(StatusCode::BAD_REQUEST, "Bad URL");
            };
            let path_trimmed = parsed.path().trim_start_matches('/');
            let mut parts = path_trimmed.splitn(2, '/');
            let (Some(doc_id), Some(rel)) = (parts.next(), parts.next()) else {
                return deny(StatusCode::FORBIDDEN, "Denied");
            };
            let doc_dir_opt = {
                let Ok(s) = shared_for_doc_proto.lock() else {
                    return deny(StatusCode::INTERNAL_SERVER_ERROR, "Lock error");
                };
                s.find_doc(doc_id).and_then(|d| {
                    if is_raw_text(&d.kind) {
                        None
                    } else {
                        d.path
                            .as_deref()
                            .and_then(|p| Path::new(p).parent())
                            .map(|p| p.to_path_buf())
                    }
                })
            };
            let Some(doc_dir) = doc_dir_opt else {
                return deny(StatusCode::FORBIDDEN, "Denied");
            };
            let Ok(resolved) = image_path(&doc_dir, rel) else {
                return deny(StatusCode::NOT_FOUND, "Not found");
            };
            let Ok(bytes) = fs::read(&resolved) else {
                return deny(StatusCode::NOT_FOUND, "Not found");
            };
            HttpResponse::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, guess_mime(&resolved))
                .header("X-Content-Type-Options", "nosniff")
                .header("Access-Control-Allow-Origin", "http://tauri.localhost")
                .body(bytes)
                .unwrap()
        })
        // Isolated scriptless export page protocol: GET http://mddoc-export.localhost/<token>.html
        .register_uri_scheme_protocol("mddoc-export", move |ctx, req| {
            let deny = || {
                HttpResponse::builder()
                    .status(StatusCode::FORBIDDEN)
                    .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
                    .body(b"Denied".to_vec())
                    .unwrap()
            };
            if req.method() != Method::GET {
                return deny();
            }
            let Ok(parsed) = url::Url::parse(&req.uri().to_string()) else {
                return deny();
            };
            let name = parsed.path().trim_start_matches('/');
            let Some(token) = name.strip_suffix(".html") else {
                return deny();
            };
            let store = ctx.app_handle().state::<ExportPageStore>();
            let html_opt = store.pages.lock().ok().and_then(|g| g.get(token).cloned());
            let Some(html) = html_opt else {
                return deny();
            };
            HttpResponse::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                .header(
                    header::CONTENT_SECURITY_POLICY,
                    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'none'; base-uri 'none'; form-action 'none'",
                )
                .header("X-Content-Type-Options", "nosniff")
                .header("Cache-Control", "no-store")
                .body(html.into_bytes())
                .unwrap()
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            // Check crash recovery snapshot before creating window (never silently ignore unreadable recovery.json)
            let rec_file = {
                let s = shared_for_setup.lock().unwrap();
                s.recovery_file()
            };
            let mut recovered = false;
            if rec_file.exists() {
                let raw = match fs::read_to_string(&rec_file) {
                    Ok(r) => r,
                    Err(e) => {
                        app.dialog()
                            .message(format!(
                                "无法读取未保存草稿文件（{}）。\n原 recovery.json 保持不变，请备份后检查文件权限或编码。",
                                e
                            ))
                            .title("草稿恢复未完成")
                            .kind(MessageDialogKind::Error)
                            .blocking_show();
                        app.handle().exit(1);
                        return Ok(());
                    }
                };
                match parse_recovery(&raw) {
                    Ok(rec) if !rec.documents.is_empty() => {
                        let restore = app
                            .dialog()
                            .message(format!(
                                "发现 {} 份未保存草稿，是否恢复？\n草稿将恢复为未命名标签；原文件不会被自动覆盖。",
                                rec.documents.len()
                            ))
                            .title("恢复未保存草稿")
                            .kind(MessageDialogKind::Info)
                            .buttons(MessageDialogButtons::OkCancelCustom(
                                "恢复草稿".to_string(),
                                "忽略".to_string(),
                            ))
                            .blocking_show();
                        if restore {
                            let mut s = shared_for_setup.lock().unwrap();
                            s.documents.clear();
                            for draft in rec.documents {
                                let caps = text_capabilities(
                                    &draft.text,
                                    &draft.kind,
                                    Some(&draft.eol_policy),
                                    draft.read_only,
                                );
                                let mut d = DocumentRecord::empty();
                                d.text = draft.text.clone();
                                d.original = draft.text;
                                d.dirty = true;
                                d.bom = draft.bom;
                                d.eol = draft.eol;
                                d.kind = caps.kind;
                                d.extension = caps.extension;
                                d.eol_policy = caps.eol_policy;
                                d.read_only = caps.read_only;
                                d.read_only_reason = caps.read_only_reason;
                                s.documents.push(d);
                            }
                            let idx = rec.active.min(s.documents.len().saturating_sub(1));
                            s.active_id = s.documents[idx].id.clone();
                            recovered = true;
                        }
                    }
                    Err(msg) => {
                        app.dialog()
                            .message(format!(
                                "{}\n原 recovery.json 保持不变。请先备份草稿文件，再检查格式或分批恢复。",
                                msg
                            ))
                            .title("草稿恢复未完成")
                            .kind(MessageDialogKind::Error)
                            .blocking_show();
                        app.handle().exit(1);
                        return Ok(());
                    }
                    _ => {}
                }
            }

            if !recovered {
                let mut s = shared_for_setup.lock().unwrap();
                if let Some(first_file) = s.launch_queue.pop_front() {
                    s.documents.clear();
                    if let Err(err) = s.load_file(&first_file) {
                        let mut fallback = DocumentRecord::empty();
                        fallback.text = WELCOME_MD.to_string();
                        fallback.original = WELCOME_MD.to_string();
                        s.active_id = fallback.id.clone();
                        s.documents.push(fallback);
                        s.launch_notice = Some(format!("打开失败：{}", err));
                    }
                }
            }

            let (win_w, win_h, saved_win, bg, title_str, start_max, webview_dir) = {
                let s = shared_for_setup.lock().unwrap();
                let wp = s.prefs.window.clone();
                let (w, h, m) = wp
                    .as_ref()
                    .map(|p| (p.width.max(840) as f64, p.height.max(580) as f64, p.maximized))
                    .unwrap_or((1280.0, 820.0, false));
                let (r, g, b) = theme_bg_rgb(&s.prefs.theme);
                (
                    w,
                    h,
                    wp,
                    tauri::window::Color(r, g, b, 255),
                    s.window_title(),
                    m,
                    s.webview_data_dir(),
                )
            };

            let hidden = std::env::var("MDDOC_TEST_HIDDEN").as_deref() == Ok("1");
            let main_win = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App(PathBuf::from("index.html")),
            )
            .data_directory(webview_dir)
            .title(&title_str)
            .inner_size(win_w, win_h)
            .min_inner_size(840.0, 580.0)
            .background_color(bg)
            .visible(!hidden)
            .on_navigation(|url| {
                // P1-1 fix: strictly lock scheme, host, no port, no userinfo, app paths only.
                url.scheme() == "http"
                    && url.host_str() == Some("tauri.localhost")
                    && url.port().is_none()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && matches!(url.path(), "/" | "/index.html")
            })
            .build()?;

            // Restore saved window position if visible on any current monitor (supports negative left monitors).
            if let Some(ref wp) = saved_win {
                if let Ok(monitors) = main_win.available_monitors() {
                    let areas: Vec<(i32, i32, u32, u32)> = monitors
                        .iter()
                        .map(|m| {
                            let scale = m.scale_factor().max(0.5);
                            let pos = m.position().to_logical::<i32>(scale);
                            let sz = m.size().to_logical::<u32>(scale);
                            (pos.x, pos.y, sz.width, sz.height)
                        })
                        .collect();
                    if let Some((lx, ly)) = normalize_window_position(wp, &areas) {
                        let _ = main_win.set_position(tauri::LogicalPosition::new(lx, ly));
                    }
                }
            }

            // P1-1 fix: Deny all WebView2 new-window popups (window.open / target="_blank"),
            // and disable Edge built-in browser accelerators (Ctrl+R/F5 reload, Ctrl+P print, Ctrl+F browser find)
            // so MdDoc's own shortcuts work reliably without losing unsaved edits.
            #[cfg(windows)]
            {
                let _ = main_win.with_webview(|wv| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                    use webview2_com::NewWindowRequestedEventHandler;
                    use windows_core::Interface;
                    if let Ok(core) = wv.controller().CoreWebView2() {
                        if let Ok(settings) = core.Settings() {
                            if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
                                let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false);
                            }
                        }
                        let mut tok = 0i64;
                        let handler = NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                            if let Some(a) = args {
                                let _ = a.SetHandled(true);
                            }
                            Ok(())
                        }));
                        let _ = core.add_NewWindowRequested(&handler, &mut tok);
                    }
                });
            }

            if !hidden && start_max {
                let _ = main_win.maximize();
            }

            let menu = build_menu(&handle)?;
            app.set_menu(menu)?;

            let shared_menu = shared_for_menu.clone();
            app.on_menu_event(move |app_h, event| {
                handle_menu_event(app_h, event.id().as_ref(), &shared_menu);
            });

            // Window events: close-flush coordination, focus check, window bounds persistence, OS drag-drop token
            let shared_win = shared_for_setup.clone();
            let rec_io_win = rec_io_for_setup.clone();
            let handle_win = handle.clone();
            let win_for_bounds = main_win.clone();
            main_win.on_window_event(move |event| match event {
                WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                    if win_for_bounds.is_minimized().unwrap_or(false) {
                        return;
                    }
                    let maximized = win_for_bounds.is_maximized().unwrap_or(false);
                    let scale = win_for_bounds.scale_factor().unwrap_or(1.0).max(0.5);
                    if let Ok(mut s) = shared_win.lock() {
                        if s.closing {
                            return;
                        }
                        if maximized {
                            let prev = s.prefs.window.clone().unwrap_or(WindowPrefs {
                                width: 1280,
                                height: 820,
                                x: None,
                                y: None,
                                maximized: true,
                            });
                            s.prefs.window = Some(WindowPrefs {
                                maximized: true,
                                ..prev
                            });
                            s.schedule_window_prefs_save();
                        } else if let (Ok(sz), Ok(pos)) = (win_for_bounds.inner_size(), win_for_bounds.outer_position()) {
                            let lsz = sz.to_logical::<u32>(scale);
                            let lpos = pos.to_logical::<i32>(scale);
                            if lsz.width >= 840 && lsz.height >= 580 {
                                s.prefs.window = Some(WindowPrefs {
                                    width: lsz.width,
                                    height: lsz.height,
                                    x: Some(lpos.x),
                                    y: Some(lpos.y),
                                    maximized: false,
                                });
                                s.schedule_window_prefs_save();
                            }
                        }
                    }
                }
                WindowEvent::Focused(true) => {
                    let s_bg = shared_win.clone();
                    let h_bg = handle_win.clone();
                    std::thread::spawn(move || run_two_phase_monitor(&h_bg, &s_bg));
                }
                WindowEvent::CloseRequested { api, .. } => {
                    enum CloseAction {
                        Allow,
                        AllowEarlyShutdown,
                        PreventOnly,
                        PromptFlush,
                    }
                    let action = {
                        let mut s = shared_win.lock().unwrap();
                        if s.closing {
                            CloseAction::Allow
                        } else if s.busy || !s.reservations.is_empty() {
                            CloseAction::PreventOnly
                        } else if s.renderer_ready {
                            s.close_requested = true;
                            CloseAction::PromptFlush
                        } else {
                            CloseAction::AllowEarlyShutdown
                        }
                    };
                    match action {
                        CloseAction::Allow => {}
                        CloseAction::AllowEarlyShutdown => {
                            let _io_guard = rec_io_win.lock();
                            if let Ok(mut s) = shared_win.lock() {
                                let _ = flush_recovery_now_sync(&mut s);
                                s.closing = true;
                                if s.window_prefs_due.is_some() {
                                    let _ = s.save_prefs();
                                }
                            }
                        }
                        CloseAction::PreventOnly => {
                            api.prevent_close();
                        }
                        CloseAction::PromptFlush => {
                            api.prevent_close();
                            // P0-1 fix: emit exact "close-flush" command expected by renderer.js
                            let _ = handle_win.emit_to("main", "mddoc:command", "close-flush");
                        }
                    }
                }
                WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                    let all_paths: Vec<String> = paths
                        .into_iter()
                        .filter_map(|p| p.to_str().map(|s| s.to_string()))
                        .collect();
                    let doc_paths: Vec<String> = all_paths
                        .iter()
                        .filter(|s| is_valid_dropped_file(s))
                        .cloned()
                        .collect();
                    let img_paths: Vec<String> = all_paths
                        .into_iter()
                        .filter(|s| is_valid_dropped_image(s))
                        .collect();
                    if !doc_paths.is_empty() {
                        // Keep up to 21 so mddoc_open_dropped explicitly reports >20 limit error
                        let bounded: Vec<String> = doc_paths.into_iter().take(21).collect();
                        let token = {
                            let mut s = shared_win.lock().unwrap();
                            s.push_pending_drop(bounded)
                        };
                        let _ = handle_win.emit_to("main", "mddoc:document-drop", token);
                    } else if !img_paths.is_empty() {
                        let bounded: Vec<String> = img_paths.into_iter().take(20).collect();
                        let token = {
                            let mut s = shared_win.lock().unwrap();
                            s.push_pending_drop(bounded)
                        };
                        let _ = handle_win.emit_to("main", "mddoc:image-drop", token);
                    }
                }
                _ => {}
            });

            // Background worker: 200ms debounced off-lock recovery flusher + 1.5s two-phase external file monitor
            let shared_bg = shared_for_setup.clone();
            let rec_io_bg = rec_io_for_setup.clone();
            let handle_bg = handle.clone();
            std::thread::spawn(move || {
                let mut tick = 0u32;
                loop {
                    std::thread::sleep(Duration::from_millis(200));
                    tick = tick.wrapping_add(1);
                    let maybe_rec = {
                        let Ok(mut s) = shared_bg.lock() else { break };
                        if s.closing {
                            break;
                        }
                        s.take_due_recovery_snapshot(false)
                    };
                    if let Some((epoch, path, payload)) = maybe_rec {
                        // P1-2 fix: hold recovery_io_lock and re-check closing & epoch before touching disk
                        if let Ok(_io_guard) = rec_io_bg.lock() {
                            let still_current = shared_bg
                                .lock()
                                .map(|s| !s.closing && s.recovery_epoch == epoch)
                                .unwrap_or(false);
                            if still_current
                                && write_recovery_payload_offlock(&path, payload.as_deref()).is_err()
                            {
                                let _ = handle_bg.emit_to("main", "mddoc:command", "recovery-error");
                            }
                        }
                    }
                    let maybe_win_prefs = {
                        let Ok(mut s) = shared_bg.lock() else { break };
                        if s.closing {
                            break;
                        }
                        s.take_due_window_prefs_json()
                    };
                    if let Some((epoch, io_lock, prefs_path, prefs_json)) = maybe_win_prefs {
                        if write_prefs_if_newer(
                            &io_lock,
                            epoch,
                            &prefs_path,
                            prefs_json.as_bytes(),
                        )
                        .is_err()
                        {
                            if let Ok(mut s) = shared_bg.lock() {
                                if !s.closing
                                    && s.prefs_epoch == epoch
                                    && s.window_prefs_due.is_none()
                                {
                                    s.window_prefs_due =
                                        Some(Instant::now() + Duration::from_millis(500));
                                }
                            }
                        }
                    }
                    if tick % 8 == 0 {
                        run_two_phase_monitor(&handle_bg, &shared_bg);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mddoc_renderer_ready,
            mddoc_bootstrap,
            mddoc_refresh_preferences,
            mddoc_clear_recent,
            mddoc_preferences,
            mddoc_new,
            mddoc_activate,
            mddoc_preflight_edit,
            mddoc_change,
            mddoc_open,
            mddoc_save,
            mddoc_close_document,
            mddoc_close_other_documents,
            mddoc_close_ready,
            mddoc_close_cancel,
            mddoc_tab_context_menu,
            mddoc_has_pending_launch,
            mddoc_open_launch,
            mddoc_open_dropped,
            mddoc_external_prepare,
            mddoc_external_finish,
            mddoc_import_images,
            mddoc_import_dropped_images,
            mddoc_choose_images,
            mddoc_copy_document,
            mddoc_help,
            mddoc_open_link,
            mddoc_open_rendered_link,
            mddoc_export,
        ])
        .run(tauri::generate_context!())
        .expect("MdDoc Tauri application failed to start");
}

#[cfg(test)]
mod lib_tests {
    use super::*;

    #[test]
    fn verifies_authoritative_document_links() {
        let md = "See [Guide](../guide.md) and [中文说明](<docs/设计 说明.md>) and <a href=\"other.md\">Other</a>.\n\n```html\n<a href=\"code_fake.md\">Fake</a>\n```\n";
        assert!(document_contains_link_href(md, "../guide.md"));
        assert!(document_contains_link_href(md, "docs/设计 说明.md"));
        assert!(document_contains_link_href(md, "docs/%E8%AE%BE%E8%AE%A1%20%E8%AF%B4%E6%98%8E.md"));
        assert!(document_contains_link_href(md, "other.md"));
        assert!(!document_contains_link_href(md, "code_fake.md"));
        assert!(!document_contains_link_href(md, "../secret.md"));
        assert!(!document_contains_link_href(md, ""));
    }

    #[test]
    fn embedded_rust_help_bundle_contains_rust_crates_without_chromium_bloat() {
        let mut dec = GzDecoder::new(HELP_LICENSES_GZ);
        let mut raw = String::new();
        dec.read_to_string(&mut raw).expect("decompress embedded rust help");
        let parsed: Value = serde_json::from_str(&raw).expect("valid help json");
        let items = parsed
            .get("licenses")
            .and_then(|v| v.as_array())
            .expect("licenses array");
        assert!(items.len() >= 50, "expected frontend + Rust crate notices");
        let names: Vec<&str> = items
            .iter()
            .filter_map(|x| x.get("name").and_then(|n| n.as_str()))
            .collect();
        assert!(
            names.iter().any(|n| n.starts_with("Rust crate: tauri ")),
            "must include Tauri crate license notice"
        );
        assert!(
            !names.iter().any(|n| n.starts_with("Chromium / ")),
            "must not embed 500+ unused Electron/Chromium entries in Rust binary"
        );
    }
}
