use crate::doc_kind::is_raw_text;
use crate::state::AppState;
use serde_json::json;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager};

pub struct DynamicMenuHandles {
    pub copy_doc: MenuItem<tauri::Wry>,
    pub export_sub: Submenu<tauri::Wry>,
    pub undo: MenuItem<tauri::Wry>,
    pub redo: MenuItem<tauri::Wry>,
    pub replace: MenuItem<tauri::Wry>,
    pub jump_heading: MenuItem<tauri::Wry>,
    pub source_toggle: MenuItem<tauri::Wry>,
    last_state_key: Mutex<String>,
}

impl DynamicMenuHandles {
    /// Dynamically enable/disable Markdown-only and editable-only native menu items
    /// whenever the active tab's document kind or read-only status changes (mirrors Electron `title()`).
    pub fn sync_for_active(&self, state: &AppState) {
        let doc = state.active_doc();
        let raw = is_raw_text(&doc.kind);
        let ro = doc.read_only;
        let key = format!("{}:{}", doc.kind, if ro { '1' } else { '0' });
        if let Ok(mut prev) = self.last_state_key.lock() {
            if *prev == key {
                return;
            }
            *prev = key;
        }
        let _ = self.copy_doc.set_enabled(!raw);
        let _ = self.export_sub.set_enabled(!raw);
        let _ = self.jump_heading.set_enabled(!raw);
        let _ = self.source_toggle.set_enabled(!raw);
        let _ = self.replace.set_enabled(!ro);
        let _ = self.undo.set_enabled(!ro);
        let _ = self.redo.set_enabled(!ro);
    }
}

pub fn build_menu(app: &AppHandle) -> tauri::Result<(Menu<tauri::Wry>, DynamicMenuHandles)> {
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

    let copy_doc = MenuItem::with_id(app, "cmd:copy-document", "复制文档和图片…", true, None::<&str>)?;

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
            &copy_doc,
            &PredefinedMenuItem::separator(app)?,
            &export_sub,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:quit", "退出", true, Some("Alt+F4"))?,
        ],
    )?;

    let undo = MenuItem::with_id(app, "cmd:undo", "撤销", true, Some("CmdOrCtrl+Z"))?;
    let redo = MenuItem::with_id(app, "cmd:redo", "重做", true, Some("CmdOrCtrl+Shift+Z"))?;
    let replace = MenuItem::with_id(app, "cmd:replace", "替换…", true, Some("CmdOrCtrl+Alt+F"))?;

    let edit_menu = Submenu::with_items(
        app,
        "编辑(&E)",
        true,
        &[
            &undo,
            &redo,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("剪切"))?,
            &PredefinedMenuItem::copy(app, Some("复制"))?,
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
            &PredefinedMenuItem::select_all(app, Some("全选"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:find", "查找…", true, Some("CmdOrCtrl+F"))?,
            &replace,
            &MenuItem::with_id(app, "cmd:goto-line", "跳转到行…", true, Some("CmdOrCtrl+G"))?,
        ],
    )?;

    let jump_heading =
        MenuItem::with_id(app, "cmd:jump-heading", "跳转到标题…", true, Some("CmdOrCtrl+Shift+O"))?;
    let source_toggle =
        MenuItem::with_id(app, "cmd:source", "切换源码 / 即时渲染", true, Some("CmdOrCtrl+/"))?;

    let view_menu = Submenu::with_items(
        app,
        "视图(&V)",
        true,
        &[
            &MenuItem::with_id(app, "cmd:palette", "命令面板…", true, Some("CmdOrCtrl+Shift+P"))?,
            &jump_heading,
            &MenuItem::with_id(app, "cmd:switch-document", "快速切换文档…", true, Some("CmdOrCtrl+Alt+O"))?,
            &MenuItem::with_id(app, "cmd:next-tab", "下一个标签", true, Some("Ctrl+Tab"))?,
            &MenuItem::with_id(app, "cmd:previous-tab", "上一个标签", true, Some("Ctrl+Shift+Tab"))?,
            &PredefinedMenuItem::separator(app)?,
            &source_toggle,
            &MenuItem::with_id(app, "cmd:focus", "专注模式", true, Some("F8"))?,
            &MenuItem::with_id(app, "cmd:toggle-sidebar", "显示 / 隐藏侧边栏", true, Some("CmdOrCtrl+Alt+B"))?,
            &MenuItem::with_id(app, "cmd:toggle-header", "折叠 / 展开顶部栏", true, Some("CmdOrCtrl+Alt+H"))?,
            &MenuItem::with_id(app, "cmd:theme", "切换浅色 / 深色主题", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "cmd:fullscreen", "全屏", true, Some("F11"))?,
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

    let menu = Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu, &help_menu])?;
    let handles = DynamicMenuHandles {
        copy_doc,
        export_sub,
        undo,
        redo,
        replace,
        jump_heading,
        source_toggle,
        last_state_key: Mutex::new(String::new()),
    };
    Ok((menu, handles))
}

pub fn toggle_main_fullscreen(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let next = !win.is_fullscreen().unwrap_or(false);
        let _ = win.set_fullscreen(next);
    }
}

pub fn handle_menu_event(app: &AppHandle, id: &str, shared: &Arc<Mutex<AppState>>) {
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
                let _ = app.emit_to(
                    "main",
                    "mddoc:tab-action",
                    json!({ "action": action, "id": doc_id }),
                );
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
