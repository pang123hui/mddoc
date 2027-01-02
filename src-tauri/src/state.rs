use crate::capacity::{MAX_SESSION, MAX_TABS};
use crate::doc_kind::{document_extension, document_kind, is_raw_text, text_capabilities};
use crate::file_utils::{
    atomic_write, atomic_write_opts, decode_document, is_unc_path, path_eq_ci, sha256_hex,
    strip_verbatim, MAX_DOCUMENT,
};
use crate::recovery::{RecoveryDraft, RecoveryFilePayload};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};
use uuid::Uuid;

pub const WELCOME_MD: &str = include_str!("../../src/welcome.md");
pub const SIDEBAR_MIN_WIDTH: i32 = 180;
pub const SIDEBAR_MAX_WIDTH: i32 = 480;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowPrefs {
    pub width: u32,
    pub height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<i32>,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_font_size")]
    pub font_size: i32,
    #[serde(default = "default_page_width")]
    pub page_width: String,
    #[serde(default)]
    pub recent: Vec<String>,
    #[serde(default)]
    pub pdf_landscape: bool,
    #[serde(default)]
    pub pdf_page_numbers: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sidebar_width: Option<i32>,
    #[serde(default)]
    pub header_collapsed: bool,
    #[serde(default)]
    pub sidebar_hidden: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window: Option<WindowPrefs>,
}

fn default_theme() -> String { "light".to_string() }
fn default_font_size() -> i32 { 18 }
fn default_page_width() -> String { "wide".to_string() }

impl Default for Preferences {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            font_size: default_font_size(),
            page_width: default_page_width(),
            recent: Vec::new(),
            pdf_landscape: false,
            pdf_page_numbers: false,
            sidebar_width: None,
            header_collapsed: false,
            sidebar_hidden: false,
            window: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileFingerprint {
    pub size: u64,
    pub mtime_ns: u128,
}

pub fn file_fingerprint(meta: &fs::Metadata) -> FileFingerprint {
    let mtime_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    FileFingerprint {
        size: meta.len(),
        mtime_ns,
    }
}

#[derive(Debug, Clone)]
pub struct DocumentRecord {
    pub id: String,
    pub generation: u64,
    pub path: Option<String>,
    pub text: String,
    pub original: String,
    pub dirty: bool,
    pub bom: bool,
    pub eol: String,
    pub disk_hash: Option<String>,
    pub disk_fingerprint: Option<FileFingerprint>,
    pub preserve_missing: bool,
    pub kind: String,
    pub extension: String,
    pub eol_policy: String,
    pub read_only: bool,
    pub read_only_reason: String,
}

impl DocumentRecord {
    pub fn empty() -> Self {
        let caps = text_capabilities("", "markdown", None, false);
        Self {
            id: Uuid::new_v4().to_string(),
            generation: 0,
            path: None,
            text: String::new(),
            original: String::new(),
            dirty: false,
            bom: false,
            eol: "\n".to_string(),
            disk_hash: None,
            disk_fingerprint: None,
            preserve_missing: false,
            kind: caps.kind,
            extension: caps.extension,
            eol_policy: caps.eol_policy,
            read_only: caps.read_only,
            read_only_reason: caps.read_only_reason,
        }
    }

    pub fn display_name(&self) -> String {
        self.path
            .as_deref()
            .and_then(|p| Path::new(p).file_name())
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("未命名{}", document_extension(&self.kind)))
    }

    pub fn display_eol(&self) -> &'static str {
        if is_raw_text(&self.kind) {
            match self.eol_policy.as_str() {
                "lf" => "LF",
                "crlf" => "CRLF",
                "none" => "NONE",
                "mixed" => "MIXED",
                "cr" => "CR",
                _ => "LF",
            }
        } else if self.eol == "\r\n" {
            "CRLF"
        } else {
            "LF"
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabSummary {
    pub id: String,
    pub kind: String,
    pub read_only: bool,
    pub name: String,
    pub path: Option<String>,
    pub dirty: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeDocument {
    pub id: String,
    pub generation: u64,
    pub path: Option<String>,
    pub name: String,
    pub text: String,
    pub dirty: bool,
    pub kind: String,
    pub extension: String,
    pub read_only: bool,
    pub read_only_reason: String,
    pub eol_policy: String,
    pub image_base: String,
    pub eol: String,
    pub tabs: Vec<TabSummary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_warning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub save_warning: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExternalCandidate {
    pub version: u64,
    pub status: String, // "changed" | "missing" | "unchanged" | "error"
    pub message: String,
    pub hash: Option<String>,
    pub fingerprint: Option<FileFingerprint>,
    pub text: Option<String>,
    pub bom: bool,
    pub eol: String,
    pub kind: String,
    pub eol_policy: String,
    pub read_only: bool,
    pub read_only_reason: String,
}

#[derive(Debug, Clone)]
pub struct ExternalReservation {
    pub token: String,
    pub path: String,
    pub generation: u64,
    pub replacement: DocumentRecord,
}

#[derive(Debug, Clone)]
pub struct FinishedReload {
    pub token: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalChangeEvent {
    pub id: String,
    pub generation: u64,
    pub version: u64,
    pub status: String,
    pub message: String,
}

pub struct PendingDrop {
    pub paths: Vec<String>,
    pub expires: Instant,
}

/// Lock-free snapshot for Phase 1 of two-phase external file monitoring.
pub struct MonitorSnapshot {
    pub id: String,
    pub path: String,
    pub generation: u64,
    pub disk_hash: Option<String>,
    pub disk_fingerprint: Option<FileFingerprint>,
    pub preserve_missing: bool,
    pub doc_kind: String,
    pub prev_candidate_status: Option<String>,
    pub prev_candidate_hash: Option<String>,
}

/// Result produced off-lock in Phase 2 of external file monitoring.
pub enum MonitorProbe {
    NoChange,
    Missing {
        id: String,
        generation: u64,
        doc_kind: String,
    },
    Unchanged {
        id: String,
        generation: u64,
        fp: FileFingerprint,
    },
    Changed {
        id: String,
        generation: u64,
        hash: String,
        fp: FileFingerprint,
        text: String,
        bom: bool,
        eol: String,
        kind: String,
        eol_policy: String,
        read_only: bool,
        read_only_reason: String,
    },
    Error {
        id: String,
        generation: u64,
        doc_kind: String,
        hash: Option<String>,
        fp: Option<FileFingerprint>,
        message: String,
    },
}

pub fn probe_disk_snapshot(snap: &MonitorSnapshot) -> MonitorProbe {
    use std::io::Read;
    let path = Path::new(&snap.path);
    let sym_meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if snap.prev_candidate_status.as_deref() == Some("missing") {
                return MonitorProbe::NoChange;
            }
            return MonitorProbe::Missing {
                id: snap.id.clone(),
                generation: snap.generation,
                doc_kind: snap.doc_kind.clone(),
            };
        }
        Err(_) => return MonitorProbe::NoChange,
    };

    if sym_meta.file_type().is_symlink() {
        if snap.prev_candidate_status.as_deref() == Some("error")
            && snap.prev_candidate_hash.as_deref() == Some("retargeted")
        {
            return MonitorProbe::NoChange;
        }
        return MonitorProbe::Error {
            id: snap.id.clone(),
            generation: snap.generation,
            doc_kind: snap.doc_kind.clone(),
            hash: Some("retargeted".to_string()),
            fp: None,
            message: "文件的实际路径已改变，已保留当前内容。".to_string(),
        };
    }

    let real = match fs::canonicalize(path) {
        Ok(r) => strip_verbatim(&r),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if snap.prev_candidate_status.as_deref() == Some("missing") {
                return MonitorProbe::NoChange;
            }
            return MonitorProbe::Missing {
                id: snap.id.clone(),
                generation: snap.generation,
                doc_kind: snap.doc_kind.clone(),
            };
        }
        Err(_) => return MonitorProbe::NoChange,
    };

    if !path_eq_ci(&real, path) {
        if snap.prev_candidate_status.as_deref() == Some("error")
            && snap.prev_candidate_hash.as_deref() == Some("retargeted")
        {
            return MonitorProbe::NoChange;
        }
        return MonitorProbe::Error {
            id: snap.id.clone(),
            generation: snap.generation,
            doc_kind: snap.doc_kind.clone(),
            hash: Some("retargeted".to_string()),
            fp: None,
            message: "文件的实际路径已改变，已保留当前内容。".to_string(),
        };
    }

    // Bounded stabilized read (up to 3 attempts) to avoid torn reads during non-atomic external writes.
    let mut stable_sample: Option<(Vec<u8>, FileFingerprint)> = None;
    for attempt in 0..3 {
        let Ok(before_meta) = fs::metadata(&real) else {
            return MonitorProbe::NoChange;
        };
        if !before_meta.is_file() {
            return MonitorProbe::NoChange;
        }
        let before_fp = file_fingerprint(&before_meta);
        if Some(&before_fp) == snap.disk_fingerprint.as_ref() && !snap.preserve_missing {
            return MonitorProbe::NoChange;
        }
        if before_meta.len() as usize > MAX_DOCUMENT {
            let msg = "外部文件已超过 12 MB 上限，无法自动重新加载。".to_string();
            if snap.prev_candidate_status.as_deref() == Some("error")
                && snap.prev_candidate_hash.as_deref() == Some("oversize")
            {
                return MonitorProbe::NoChange;
            }
            return MonitorProbe::Error {
                id: snap.id.clone(),
                generation: snap.generation,
                doc_kind: snap.doc_kind.clone(),
                hash: Some("oversize".to_string()),
                fp: Some(before_fp),
                message: msg,
            };
        }

        let expected_len = before_meta.len() as usize;
        let Ok(mut file) = fs::File::open(&real) else {
            return MonitorProbe::NoChange;
        };
        let mut buf = Vec::with_capacity(expected_len);
        if std::io::Read::by_ref(&mut file)
            .take((MAX_DOCUMENT as u64) + 1)
            .read_to_end(&mut buf)
            .is_err()
        {
            return MonitorProbe::NoChange;
        }
        drop(file);

        let Ok(after_meta) = fs::metadata(&real) else {
            return MonitorProbe::NoChange;
        };
        if !after_meta.is_file() {
            return MonitorProbe::NoChange;
        }
        let after_fp = file_fingerprint(&after_meta);
        if buf.len() == expected_len && before_fp == after_fp && buf.len() <= MAX_DOCUMENT {
            stable_sample = Some((buf, after_fp));
            break;
        }
        if attempt < 2 {
            std::thread::sleep(Duration::from_millis(15));
        }
    }

    let Some((bytes, fp)) = stable_sample else {
        // External writer is still actively mutating the file; wait for next quiet poll cycle.
        return MonitorProbe::NoChange;
    };

    let new_hash = sha256_hex(&bytes);
    if Some(new_hash.as_str()) == snap.disk_hash.as_deref() {
        return MonitorProbe::Unchanged {
            id: snap.id.clone(),
            generation: snap.generation,
            fp,
        };
    }
    if snap.prev_candidate_hash.as_deref() == Some(new_hash.as_str()) {
        return MonitorProbe::NoChange;
    }
    match decode_document(&bytes) {
        Ok(parsed) => {
            let k = document_kind(&snap.path).unwrap_or("markdown");
            let caps = text_capabilities(&parsed.text, k, None, false);
            MonitorProbe::Changed {
                id: snap.id.clone(),
                generation: snap.generation,
                hash: new_hash,
                fp,
                text: parsed.text,
                bom: parsed.bom,
                eol: parsed.eol,
                kind: caps.kind,
                eol_policy: caps.eol_policy,
                read_only: caps.read_only,
                read_only_reason: caps.read_only_reason,
            }
        }
        Err(msg) => MonitorProbe::Error {
            id: snap.id.clone(),
            generation: snap.generation,
            doc_kind: snap.doc_kind.clone(),
            hash: Some(new_hash),
            fp: Some(fp),
            message: msg,
        },
    }
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub prefs: Preferences,
    pub documents: Vec<DocumentRecord>,
    pub active_id: String,
    pub busy: bool,
    pub closing: bool,
    pub close_requested: bool,
    pub close_seq: u64,
    pub renderer_ready: bool,
    pub launch_queue: VecDeque<String>,
    pub launch_notice: Option<String>,
    pub pending_drops: VecDeque<(String, PendingDrop)>,
    pub external_version_seq: u64,
    pub external_candidates: HashMap<String, ExternalCandidate>,
    pub reservations: HashMap<String, ExternalReservation>,
    pub finished_reloads: HashMap<String, FinishedReload>,
    pub recovery_dirty: bool,
    pub recovery_due: Option<Instant>,
    pub recovery_epoch: u64,
    pub window_prefs_due: Option<Instant>,
    pub window_tracking_ready_at: Option<Instant>,
    pub prefs_epoch: u64,
    pub prefs_io_lock: Arc<Mutex<u64>>,
}

/// Validates saved window (x, y) against available monitor work areas (logical px).
/// Allows negative left-monitor coordinates while rejecting off-screen title bars.
pub fn normalize_window_position(
    saved: &WindowPrefs,
    monitors: &[(i32, i32, u32, u32)],
) -> Option<(i32, i32)> {
    let (x, y) = (saved.x?, saved.y?);
    if monitors.is_empty() {
        return None;
    }
    let w = saved.width.max(840) as i64;
    let h = saved.height.max(580) as i64;
    let left = x as i64;
    let top = y as i64;
    let right = left + w;
    let bottom = top + h;
    for &(mx, my, mw, mh) in monitors {
        let m_left = mx as i64;
        let m_top = my as i64;
        let m_right = m_left + mw as i64;
        let m_bottom = m_top + mh as i64;
        let overlap_x = right.min(m_right) - left.max(m_left);
        let overlap_y = bottom.min(m_bottom) - top.max(m_top);
        let title_bar_visible = top >= m_top && top <= m_bottom - 48;
        if overlap_x >= 120 && overlap_y >= 60 && title_bar_visible {
            return Some((x, y));
        }
    }
    None
}

impl AppState {
    pub fn new(data_dir: PathBuf, initial_files: Vec<String>) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        cleanup_orphan_temp_files(&data_dir);
        let prefs = load_prefs(&data_dir);
        let mut initial = DocumentRecord::empty();
        initial.text = WELCOME_MD.to_string();
        initial.original = WELCOME_MD.to_string();
        let active_id = initial.id.clone();
        let mut queue = VecDeque::new();
        for f in initial_files.into_iter().take(MAX_TABS) {
            queue.push_back(f);
        }
        Self {
            data_dir,
            prefs,
            documents: vec![initial],
            active_id,
            busy: false,
            closing: false,
            close_requested: false,
            close_seq: 0,
            renderer_ready: false,
            launch_queue: queue,
            launch_notice: None,
            pending_drops: VecDeque::new(),
            external_version_seq: 0,
            external_candidates: HashMap::new(),
            reservations: HashMap::new(),
            finished_reloads: HashMap::new(),
            recovery_dirty: false,
            recovery_due: None,
            recovery_epoch: 0,
            window_prefs_due: None,
            window_tracking_ready_at: None,
            prefs_epoch: 0,
            prefs_io_lock: Arc::new(Mutex::new(0)),
        }
    }

    pub fn webview_data_dir(&self) -> PathBuf {
        self.data_dir.join("webview2")
    }

    pub fn arm_window_tracking(&mut self, delay: Duration) {
        self.window_tracking_ready_at = Some(Instant::now() + delay);
    }

    pub fn update_window_prefs(&mut self, next: WindowPrefs) -> bool {
        if self.closing {
            return false;
        }
        let ready = self
            .window_tracking_ready_at
            .map(|at| Instant::now() >= at)
            .unwrap_or(false);
        if !ready {
            return false;
        }
        if self.prefs.window.as_ref() == Some(&next) {
            return false;
        }
        self.prefs.window = Some(next);
        self.schedule_window_prefs_save();
        true
    }

    pub fn schedule_window_prefs_save(&mut self) {
        if self.closing {
            return;
        }
        self.window_prefs_due = Some(Instant::now() + Duration::from_millis(500));
    }

    pub fn take_due_window_prefs_json(&mut self) -> Option<(u64, Arc<Mutex<u64>>, PathBuf, String)> {
        if self.closing {
            self.window_prefs_due = None;
            return None;
        }
        let due = self.window_prefs_due?;
        if Instant::now() < due {
            return None;
        }
        self.window_prefs_due = None;
        let json = serde_json::to_string_pretty(&self.prefs).ok()?;
        self.prefs_epoch += 1;
        Some((
            self.prefs_epoch,
            self.prefs_io_lock.clone(),
            self.prefs_file(),
            json,
        ))
    }

    pub fn recovery_file(&self) -> PathBuf {
        self.data_dir.join("recovery.json")
    }

    pub fn prefs_file(&self) -> PathBuf {
        self.data_dir.join("preferences.json")
    }

    pub fn save_prefs(&mut self) -> Result<(), String> {
        let prev_due = self.window_prefs_due.take();
        let json = match serde_json::to_string_pretty(&self.prefs) {
            Ok(j) => j,
            Err(e) => {
                self.window_prefs_due = prev_due;
                return Err(e.to_string());
            }
        };
        self.prefs_epoch += 1;
        let epoch = self.prefs_epoch;
        let path = self.prefs_file();
        if let Err(err) = write_prefs_if_newer(&self.prefs_io_lock, epoch, &path, json.as_bytes()) {
            if self.window_prefs_due.is_none() {
                self.window_prefs_due = prev_due;
            }
            return Err(err);
        }
        Ok(())
    }

    pub fn update_prefs_transactional<F>(&mut self, mutator: F) -> Result<(), String>
    where
        F: FnOnce(&mut Preferences),
    {
        let backup_prefs = self.prefs.clone();
        let backup_due = self.window_prefs_due;
        mutator(&mut self.prefs);
        if let Err(err) = self.save_prefs() {
            self.prefs = backup_prefs;
            self.window_prefs_due = backup_due;
            return Err(err);
        }
        Ok(())
    }

    pub fn remember_recent(&mut self, file: &str) -> Result<(), String> {
        self.update_prefs_transactional(|prefs| {
            prefs.recent.retain(|p| !p.eq_ignore_ascii_case(file));
            prefs.recent.insert(0, file.to_string());
            prefs.recent.truncate(10);
        })
    }

    pub fn session_bytes(&self, extra: usize, override_id: Option<&str>, override_bytes: usize) -> usize {
        let mut sum = extra;
        for d in &self.documents {
            if Some(d.id.as_str()) == override_id {
                sum += override_bytes;
            } else {
                sum += d.text.len();
            }
        }
        sum
    }

    pub fn check_capacity(&self, extra: usize) -> Result<(), String> {
        if self.documents.len() >= MAX_TABS {
            return Err("最多同时打开 20 个标签，请先关闭一些文档。".to_string());
        }
        if self.session_bytes(extra, None, 0) > MAX_SESSION {
            return Err("打开文档的文本总量限制为 48 MB，请先关闭一些文档。".to_string());
        }
        Ok(())
    }

    pub fn active_doc(&self) -> &DocumentRecord {
        self.documents
            .iter()
            .find(|d| d.id == self.active_id)
            .unwrap_or(&self.documents[0])
    }

    pub fn find_doc(&self, id: &str) -> Option<&DocumentRecord> {
        self.documents.iter().find(|d| d.id == id)
    }

    pub fn find_doc_mut(&mut self, id: &str) -> Option<&mut DocumentRecord> {
        self.documents.iter_mut().find(|d| d.id == id)
    }

    pub fn tab_list(&self) -> Vec<TabSummary> {
        self.documents
            .iter()
            .map(|d| TabSummary {
                id: d.id.clone(),
                kind: d.kind.clone(),
                read_only: d.read_only,
                name: d.display_name(),
                path: d.path.clone(),
                dirty: d.dirty,
            })
            .collect()
    }

    pub fn safe_doc(&self, doc: &DocumentRecord) -> SafeDocument {
        SafeDocument {
            id: doc.id.clone(),
            generation: doc.generation,
            path: doc.path.clone(),
            name: doc.display_name(),
            text: doc.text.clone(),
            dirty: doc.dirty,
            kind: doc.kind.clone(),
            extension: doc.extension.clone(),
            read_only: doc.read_only,
            read_only_reason: doc.read_only_reason.clone(),
            eol_policy: doc.eol_policy.clone(),
            image_base: format!("http://mddoc-doc.localhost/{}/", doc.id),
            eol: doc.display_eol().to_string(),
            tabs: self.tab_list(),
            open_warning: None,
            save_warning: None,
        }
    }

    pub fn all_safe_docs(&self) -> Vec<SafeDocument> {
        self.documents.iter().map(|d| self.safe_doc(d)).collect()
    }

    pub fn window_title(&self) -> String {
        let d = self.active_doc();
        format!(
            "{}{} · MdDoc",
            if d.dirty { "● " } else { "" },
            d.display_name()
        )
    }

    /// Schedule a non-blocking 500ms debounced recovery snapshot write (O(1), zero disk I/O on keystroke).
    pub fn schedule_recovery(&mut self) {
        if self.closing {
            return;
        }
        self.recovery_epoch += 1;
        self.recovery_dirty = true;
        self.recovery_due = Some(Instant::now() + Duration::from_millis(500));
    }

    pub fn build_recovery_bytes(&self) -> Option<Vec<u8>> {
        let dirty_docs: Vec<&DocumentRecord> = self
            .documents
            .iter()
            .filter(|d| d.dirty || d.preserve_missing)
            .collect();
        if dirty_docs.is_empty() {
            return None;
        }
        let active_idx = dirty_docs
            .iter()
            .position(|d| d.id == self.active_id)
            .unwrap_or(0);
        let drafts: Vec<RecoveryDraft> = dirty_docs
            .iter()
            .map(|d| RecoveryDraft {
                path: d.path.clone(),
                text: d.text.clone(),
                bom: d.bom,
                eol: d.eol.clone(),
                kind: d.kind.clone(),
                extension: document_extension(&d.kind).to_string(),
                eol_policy: d.eol_policy.clone(),
                read_only: d.read_only,
            })
            .collect();
        let payload = RecoveryFilePayload {
            version: 4,
            active: active_idx,
            documents: drafts,
            time: Utc::now().to_rfc3339(),
        };
        serde_json::to_vec(&payload).ok()
    }

    pub fn requeue_failed_recovery(&mut self, failed_epoch: u64) {
        if !self.closing && self.recovery_epoch == failed_epoch && !self.recovery_dirty {
            self.recovery_dirty = true;
            self.recovery_due = Some(Instant::now() + Duration::from_millis(1000));
        }
    }

    /// Build recovery JSON payload snapshot if due; returns `(epoch, file_path, Option<json_bytes>)`.
    pub fn take_due_recovery_snapshot(&mut self, force: bool) -> Option<(u64, PathBuf, Option<Vec<u8>>)> {
        if self.closing || !self.recovery_dirty {
            return None;
        }
        if !force {
            if let Some(due) = self.recovery_due {
                if Instant::now() < due {
                    return None;
                }
            }
        }
        self.recovery_dirty = false;
        self.recovery_due = None;
        let epoch = self.recovery_epoch;
        let path = self.recovery_file();
        let has_dirty = self.documents.iter().any(|d| d.dirty || d.preserve_missing);
        if !has_dirty {
            return Some((epoch, path, None));
        }
        let bytes = self.build_recovery_bytes()?;
        Some((epoch, path, Some(bytes)))
    }

    pub fn push_pending_drop(&mut self, paths: Vec<String>) -> String {
        let now = Instant::now();
        while let Some((_, front)) = self.pending_drops.front() {
            if front.expires < now || self.pending_drops.len() >= 20 {
                self.pending_drops.pop_front();
            } else {
                break;
            }
        }
        let token = Uuid::new_v4().to_string();
        self.pending_drops.push_back((
            token.clone(),
            PendingDrop {
                paths,
                expires: now + Duration::from_secs(60),
            },
        ));
        token
    }

    pub fn take_pending_drop(&mut self, token: &str) -> Option<PendingDrop> {
        let pos = self.pending_drops.iter().position(|(t, _)| t == token)?;
        self.pending_drops.remove(pos).map(|(_, d)| d)
    }

    pub fn load_file(&mut self, file: &str) -> Result<SafeDocument, String> {
        let kind = document_kind(file)?;
        let canonical = strip_verbatim(
            &fs::canonicalize(Path::new(file))
                .map_err(|e| format!("无法打开文件：{}", e))?,
        );
        let canonical_str = canonical.to_string_lossy().to_string();
        if document_kind(&canonical_str)? != kind {
            return Err("文件别名与实际文件的文档类型不一致。".to_string());
        }

        if let Some(existing_id) = self
            .documents
            .iter()
            .find(|d| {
                d.path
                    .as_deref()
                    .map(|p| path_eq_ci(Path::new(p), &canonical))
                    .unwrap_or(false)
            })
            .map(|d| d.id.clone())
        {
            self.active_id = existing_id;
            self.schedule_recovery();
            let doc = self.active_doc().clone();
            return Ok(self.safe_doc(&doc));
        }

        let meta = fs::metadata(&canonical).map_err(|e| format!("无法读取文件信息：{}", e))?;
        if !meta.is_file() {
            return Err("不能打开文件夹。".to_string());
        }
        if meta.len() as usize > MAX_DOCUMENT {
            return Err("文档超过 12 MB。".to_string());
        }
        let bytes = fs::read(&canonical).map_err(|e| format!("读取文件失败：{}", e))?;
        let parsed = decode_document(&bytes)?;
        self.check_capacity(parsed.text.len())?;

        let caps = text_capabilities(&parsed.text, kind, None, false);
        let record = DocumentRecord {
            id: Uuid::new_v4().to_string(),
            generation: 0,
            path: Some(canonical_str.clone()),
            text: parsed.text.clone(),
            original: parsed.text,
            dirty: false,
            bom: parsed.bom,
            eol: parsed.eol,
            disk_hash: Some(sha256_hex(&bytes)),
            disk_fingerprint: Some(file_fingerprint(&meta)),
            preserve_missing: false,
            kind: caps.kind,
            extension: caps.extension,
            eol_policy: caps.eol_policy,
            read_only: caps.read_only,
            read_only_reason: caps.read_only_reason,
        };
        let id = record.id.clone();
        self.documents.push(record);
        self.active_id = id;
        let open_warning = if self.remember_recent(&canonical_str).is_err() {
            Some("文档已打开，但最近文件记录未能写入。可继续编辑和保存。".to_string())
        } else {
            None
        };
        self.schedule_recovery();
        let doc = self.active_doc().clone();
        let mut safe = self.safe_doc(&doc);
        safe.open_warning = open_warning;
        Ok(safe)
    }

    /// Phase 1: fast locked snapshot for external file monitoring.
    pub fn collect_monitor_snapshots(&self) -> Vec<MonitorSnapshot> {
        if self.busy || self.closing {
            return Vec::new();
        }
        self.documents
            .iter()
            .filter_map(|d| {
                let p = d.path.as_ref()?;
                let prev = self.external_candidates.get(&d.id);
                Some(MonitorSnapshot {
                    id: d.id.clone(),
                    path: p.clone(),
                    generation: d.generation,
                    disk_hash: d.disk_hash.clone(),
                    disk_fingerprint: d.disk_fingerprint.clone(),
                    preserve_missing: d.preserve_missing,
                    doc_kind: d.kind.clone(),
                    prev_candidate_status: prev.map(|c| c.status.clone()),
                    prev_candidate_hash: prev.and_then(|c| c.hash.clone()),
                })
            })
            .collect()
    }

    /// Phase 3: apply probe results under short lock, validating generation did not advance.
    pub fn apply_monitor_probes(&mut self, probes: Vec<MonitorProbe>) -> Vec<ExternalChangeEvent> {
        if self.closing {
            return Vec::new();
        }
        let mut events = Vec::new();
        for probe in probes {
            match probe {
                MonitorProbe::NoChange => {}
                MonitorProbe::Missing { id, generation, doc_kind } => {
                    let Some(d) = self.find_doc_mut(&id) else { continue };
                    if d.generation != generation {
                        continue;
                    }
                    d.preserve_missing = true;
                    self.schedule_recovery();
                    self.external_version_seq += 1;
                    let version = self.external_version_seq;
                    self.external_candidates.insert(
                        id.clone(),
                        ExternalCandidate {
                            version,
                            status: "missing".to_string(),
                            message: "原文件已被删除或移动。".to_string(),
                            hash: None,
                            fingerprint: None,
                            text: None,
                            bom: false,
                            eol: "\n".to_string(),
                            kind: doc_kind,
                            eol_policy: "none".to_string(),
                            read_only: false,
                            read_only_reason: String::new(),
                        },
                    );
                    events.push(ExternalChangeEvent {
                        id,
                        generation,
                        version,
                        status: "missing".to_string(),
                        message: "原文件已被删除或移动。".to_string(),
                    });
                }
                MonitorProbe::Unchanged { id, generation, fp } => {
                    let Some(d) = self.find_doc_mut(&id) else { continue };
                    if d.generation != generation {
                        continue;
                    }
                    d.disk_fingerprint = Some(fp);
                    if d.preserve_missing {
                        d.preserve_missing = false;
                        self.schedule_recovery();
                    }
                    if self.external_candidates.remove(&id).is_some() {
                        self.external_version_seq += 1;
                        events.push(ExternalChangeEvent {
                            id,
                            generation,
                            version: self.external_version_seq,
                            status: "unchanged".to_string(),
                            message: String::new(),
                        });
                    }
                }
                MonitorProbe::Changed {
                    id,
                    generation,
                    hash,
                    fp,
                    text,
                    bom,
                    eol,
                    kind,
                    eol_policy,
                    read_only,
                    read_only_reason,
                } => {
                    let valid = self
                        .find_doc(&id)
                        .map(|d| d.generation == generation && d.disk_hash.as_deref() != Some(hash.as_str()))
                        .unwrap_or(false);
                    if !valid {
                        continue;
                    }
                    self.external_version_seq += 1;
                    let version = self.external_version_seq;
                    self.external_candidates.insert(
                        id.clone(),
                        ExternalCandidate {
                            version,
                            status: "changed".to_string(),
                            message: String::new(),
                            hash: Some(hash),
                            fingerprint: Some(fp),
                            text: Some(text),
                            bom,
                            eol,
                            kind,
                            eol_policy,
                            read_only,
                            read_only_reason,
                        },
                    );
                    events.push(ExternalChangeEvent {
                        id,
                        generation,
                        version,
                        status: "changed".to_string(),
                        message: String::new(),
                    });
                }
                MonitorProbe::Error { id, generation, doc_kind, hash, fp, message } => {
                    let valid = self.find_doc(&id).map(|d| d.generation == generation).unwrap_or(false);
                    if !valid {
                        continue;
                    }
                    self.external_version_seq += 1;
                    let version = self.external_version_seq;
                    self.external_candidates.insert(
                        id.clone(),
                        ExternalCandidate {
                            version,
                            status: "error".to_string(),
                            message: message.clone(),
                            hash,
                            fingerprint: fp,
                            text: None,
                            bom: false,
                            eol: "\n".to_string(),
                            kind: doc_kind,
                            eol_policy: "none".to_string(),
                            read_only: false,
                            read_only_reason: String::new(),
                        },
                    );
                    events.push(ExternalChangeEvent {
                        id,
                        generation,
                        version,
                        status: "error".to_string(),
                        message,
                    });
                }
            }
        }
        events
    }
}

pub fn write_prefs_if_newer(
    io_lock: &Mutex<u64>,
    epoch: u64,
    path: &Path,
    bytes: &[u8],
) -> Result<(), String> {
    let mut last_written = io_lock.lock().map_err(|_| "偏好写盘锁异常".to_string())?;
    if epoch <= *last_written {
        return Ok(());
    }
    atomic_write_opts(path, bytes, false, false)?;
    *last_written = epoch;
    Ok(())
}

pub fn is_orphan_json_temp_name(name: &str) -> bool {
    for prefix in ["preferences.json.", "recovery.json."] {
        if let Some(rest) = name.strip_prefix(prefix) {
            if let Some(hex_part) = rest.strip_suffix(".tmp") {
                if hex_part.len() == 12 && hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return true;
                }
            }
        }
    }
    false
}

fn cleanup_orphan_temp_files(data_dir: &Path) {
    let Ok(entries) = fs::read_dir(data_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if is_orphan_json_temp_name(name) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

pub fn write_recovery_payload_offlock(path: &Path, bytes: Option<&[u8]>) -> Result<(), String> {
    match bytes {
        Some(data) => atomic_write_opts(path, data, false, false),
        None => {
            if let Err(e) = fs::remove_file(path) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err(format!("清理恢复草稿失败：{}", e));
                }
            }
            Ok(())
        }
    }
}

fn load_prefs(data_dir: &Path) -> Preferences {
    let path = data_dir.join("preferences.json");
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Preferences>(&raw).ok())
        .unwrap_or_default()
}

pub fn disk_state(file: &Path) -> Result<Option<String>, String> {
    let sym = match fs::symlink_metadata(file) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取目标文件信息。".to_string()),
    };
    if sym.file_type().is_symlink() {
        return Err("目标实际路径已改变，停止保存。".to_string());
    }
    let real = fs::canonicalize(file).map_err(|_| "目标实际路径已改变，停止保存。".to_string())?;
    if !path_eq_ci(&real, file) {
        return Err("目标实际路径已改变，停止保存。".to_string());
    }
    let meta = fs::metadata(&real).map_err(|_| "无法读取目标文件信息。".to_string())?;
    if !meta.is_file() {
        return Err("目标不是普通文件。".to_string());
    }
    if meta.len() as usize > MAX_DOCUMENT {
        return Err("目标文件超过 12 MiB，停止保存。".to_string());
    }
    let bytes = fs::read(&real).map_err(|e| format!("读取目标文件失败：{}", e))?;
    Ok(Some(sha256_hex(&bytes)))
}

pub fn theme_bg_rgb(theme: &str) -> (u8, u8, u8) {
    if theme == "dark" {
        (0x1f, 0x24, 0x20)
    } else {
        (0xf7, 0xf6, 0xf1)
    }
}

pub fn parse_launch_files(args: &[String], cwd: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for arg in args.iter().skip(1) {
        if arg.is_empty() || arg.starts_with('-') || arg.starts_with(r"\\") || arg.starts_with("//") {
            continue;
        }
        let p = Path::new(arg);
        if is_unc_path(p) {
            continue;
        }
        let abs = if p.is_absolute() {
            p.to_path_buf()
        } else {
            cwd.join(p)
        };
        if is_unc_path(&abs) {
            continue;
        }
        if let Some(s) = abs.to_str() {
            if document_kind(s).is_ok() {
                out.push(s.to_string());
            }
        }
    }
    out
}

pub fn is_valid_dropped_file(file: &str) -> bool {
    if file.is_empty() || file.len() > 32768 || file.contains('\0') || file.starts_with(r"\\") || file.starts_with("//") {
        return false;
    }
    let p = Path::new(file);
    p.is_absolute() && !is_unc_path(p) && document_kind(file).is_ok()
}

pub fn flush_recovery_now_sync(state: &mut AppState) -> Result<(), String> {
    state.recovery_dirty = false;
    state.recovery_due = None;
    state.recovery_epoch = state.recovery_epoch.wrapping_add(1);
    let path = state.recovery_file();
    if let Some(bytes) = state.build_recovery_bytes() {
        atomic_write(&path, &bytes, false)?;
    } else if path.exists() {
        if let Err(e) = fs::remove_file(&path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(format!("删除恢复草稿失败：{}", e));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_multi_display_window_position() {
        let monitors = vec![(-1920, 0, 1920, 1040), (0, 0, 1920, 1040)];
        let left_ok = WindowPrefs { width: 1200, height: 800, x: Some(-1600), y: Some(80), maximized: false };
        assert_eq!(normalize_window_position(&left_ok, &monitors), Some((-1600, 80)));

        let offscreen_top = WindowPrefs { width: 1200, height: 800, x: Some(100), y: Some(-40), maximized: false };
        assert_eq!(normalize_window_position(&offscreen_top, &monitors), None);

        let far_right = WindowPrefs { width: 1200, height: 800, x: Some(5000), y: Some(100), maximized: false };
        assert_eq!(normalize_window_position(&far_right, &monitors), None);
        assert_eq!(normalize_window_position(&left_ok, &[]), None);
    }

    #[test]
    fn loads_file_detects_external_change_two_phase_and_filters_unc() {
        let base = std::env::temp_dir().join(format!("mddoc_st_{}", Uuid::new_v4()));
        let data = base.join("data");
        fs::create_dir_all(&base).unwrap();
        let f = base.join("note.md");
        fs::write(&f, b"\xef\xbb\xbf# Hello\r\n").unwrap();

        let mut st = AppState::new(data, vec![]);
        let loaded = st.load_file(f.to_str().unwrap()).unwrap();
        assert_eq!(loaded.eol, "CRLF");
        assert!(loaded.image_base.starts_with("http://mddoc-doc.localhost/"));

        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&f, b"\xef\xbb\xbf# Changed externally\r\n").unwrap();
        let snaps = st.collect_monitor_snapshots();
        let probes: Vec<MonitorProbe> = snaps.iter().map(probe_disk_snapshot).collect();
        let events = st.apply_monitor_probes(probes);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].status, "changed");

        // UNC launch args must be rejected
        let args = vec!["mddoc.exe".into(), r"\\server\share\a.md".into()];
        assert!(parse_launch_files(&args, &base).is_empty());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn cleans_orphan_temps_and_prevents_stale_window_prefs_overwrite() {
        let base = std::env::temp_dir().join(format!("mddoc_prefs_{}", Uuid::new_v4()));
        let data = base.join("data");
        fs::create_dir_all(&data).unwrap();
        let orphan = data.join("preferences.json.31806593cb5a.tmp");
        let keep = data.join("user-note.tmp");
        fs::write(&orphan, b"stale").unwrap();
        fs::write(&keep, b"keep").unwrap();

        let mut st = AppState::new(data.clone(), vec![]);
        assert!(!orphan.exists(), "orphan atomic temp file must be cleaned on startup");
        assert!(keep.exists(), "unrelated .tmp files must never be deleted");
        assert_eq!(st.webview_data_dir(), data.join("webview2"));

        // Simulate background window resize snapshot captured at epoch 1...
        st.window_prefs_due = Some(Instant::now() - Duration::from_millis(10));
        let (stale_epoch, io_lock, prefs_path, stale_json) =
            st.take_due_window_prefs_json().expect("due snapshot");
        assert_eq!(stale_epoch, 1);

        // ...before background thread flushes epoch 1, main command writes dark theme at epoch 2
        st.prefs.theme = "dark".to_string();
        st.save_prefs().unwrap();
        assert_eq!(st.prefs_epoch, 2);

        // Late background flush of epoch 1 must be dropped without overwriting dark theme
        write_prefs_if_newer(&io_lock, stale_epoch, &prefs_path, stale_json.as_bytes()).unwrap();
        let on_disk: Preferences =
            serde_json::from_str(&fs::read_to_string(&prefs_path).unwrap()).unwrap();
        assert_eq!(on_disk.theme, "dark");

        // Transactional update must roll back in-memory preferences if disk write fails
        // (simulate write failure by pointing data_dir to a regular file instead of directory)
        let blocked_parent = base.join("file_not_dir");
        fs::write(&blocked_parent, b"blocker").unwrap();
        st.data_dir = blocked_parent;
        let pending_due = Some(Instant::now() + Duration::from_secs(5));
        st.window_prefs_due = pending_due;
        let err = st.update_prefs_transactional(|p| {
            p.theme = "light".to_string();
            p.font_size = 24;
        });
        assert!(err.is_err());
        assert_eq!(st.prefs.theme, "dark", "failed write must roll back in-memory theme");
        assert_eq!(st.prefs.font_size, 18, "failed write must roll back in-memory font_size");
        assert_eq!(st.window_prefs_due, pending_due, "failed write must retain pending window_prefs_due");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn window_prefs_ignores_unarmed_and_duplicate_bounds() {
        let base = std::env::temp_dir().join(format!("mddoc_win_arm_{}", Uuid::new_v4()));
        let mut st = AppState::new(base.join("data"), vec![]);
        let bounds = WindowPrefs {
            width: 1280,
            height: 820,
            x: Some(120),
            y: Some(100),
            maximized: false,
        };
        // Unarmed startup layout events must not schedule preferences.json writes
        assert!(!st.update_window_prefs(bounds.clone()));
        assert!(st.window_prefs_due.is_none());

        st.arm_window_tracking(Duration::ZERO);
        assert!(st.update_window_prefs(bounds.clone()));
        assert!(st.window_prefs_due.is_some());

        st.window_prefs_due = None;
        // Identical bounds must be deduplicated without dirtying disk state
        assert!(!st.update_window_prefs(bounds));
        assert!(st.window_prefs_due.is_none());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn failed_background_recovery_requeues_and_sync_flush_always_persists_dirty_docs() {
        let base = std::env::temp_dir().join(format!("mddoc_rec_retry_{}", Uuid::new_v4()));
        let mut st = AppState::new(base.join("data"), vec![]);
        st.documents[0].text = "unsaved crash text".to_string();
        st.documents[0].dirty = true;
        st.schedule_recovery();

        let (epoch, _path, payload) = st
            .take_due_recovery_snapshot(true)
            .expect("due recovery snapshot");
        assert!(payload.is_some());
        assert!(!st.recovery_dirty, "snapshot clears flag while in-flight");

        // Simulate transient background write failure -> must requeue dirty flag
        st.requeue_failed_recovery(epoch);
        assert!(st.recovery_dirty);
        assert!(st.recovery_due.is_some());

        // Even if recovery_dirty were cleared, emergency sync flush must still write dirty docs
        st.recovery_dirty = false;
        flush_recovery_now_sync(&mut st).expect("emergency sync flush");
        let saved = fs::read_to_string(st.recovery_file()).expect("recovery.json written");
        assert!(saved.contains("unsaved crash text"));

        let _ = fs::remove_dir_all(&base);
    }
}
