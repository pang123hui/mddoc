use crate::export_docx::markdown_to_docx;
use crate::file_utils::atomic_write;
use base64::Engine;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

pub const MAX_PNG_HEIGHT: f64 = 16_000.0;
pub const MAX_EXPORT_PAYLOAD_BYTES: usize = 80 * 1024 * 1024;
pub const EXPORT_VIEWPORT_WIDTH: f64 = 1040.0;

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPayload {
    #[serde(default)]
    pub html: String,
    #[serde(default)]
    pub css: String,
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Default)]
pub struct ExportPageStore {
    pub pages: Arc<Mutex<HashMap<String, String>>>,
}

pub fn escape_html(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

pub fn resolve_export_title(payload_title: Option<&str>, doc_path: Option<&str>) -> String {
    if let Some(t) = payload_title {
        let trimmed = t.trim();
        if !trimmed.is_empty() {
            return trimmed.chars().take(200).collect();
        }
    }
    if let Some(p) = doc_path {
        if let Some(stem) = Path::new(p).file_stem().and_then(|s| s.to_str()) {
            let trimmed = stem.trim();
            if !trimmed.is_empty() {
                return trimmed.chars().take(200).collect();
            }
        }
    }
    "MdDoc export".to_string()
}

fn contains_forbidden_html_tag(html: &str) -> bool {
    let bytes = html.as_bytes();
    let n = bytes.len();
    let mut i = 0usize;
    while i < n {
        if bytes[i] != b'<' {
            i += 1;
            continue;
        }
        // Skip HTML comments <!-- ... -->
        if i + 4 <= n && &bytes[i..i + 4] == b"<!--" {
            if let Some(end) = html[i + 4..].find("-->") {
                i += 4 + end + 3;
                continue;
            }
            break;
        }
        let mut j = i + 1;
        if j < n && bytes[j] == b'/' {
            j += 1;
        }
        let name_start = j;
        while j < n && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'-') {
            j += 1;
        }
        if j > name_start {
            let tag = &html[name_start..j];
            if tag.eq_ignore_ascii_case("script")
                || tag.eq_ignore_ascii_case("meta")
                || tag.eq_ignore_ascii_case("iframe")
                || tag.eq_ignore_ascii_case("object")
                || tag.eq_ignore_ascii_case("embed")
                || tag.eq_ignore_ascii_case("base")
                || tag.eq_ignore_ascii_case("applet")
            {
                return true;
            }
            // Advance past tag attributes while respecting single/double quotes so `<script>` inside
            // quoted `alt`/`title` attribute values never triggers a false positive.
            let mut quote: u8 = 0;
            while j < n {
                let c = bytes[j];
                if quote != 0 {
                    if c == quote {
                        quote = 0;
                    }
                } else if c == b'"' || c == b'\'' {
                    quote = c;
                } else if c == b'>' {
                    j += 1;
                    break;
                }
                j += 1;
            }
            i = j;
        } else {
            i += 1;
        }
    }
    false
}

pub fn validate_export_payload(payload: &ExportPayload) -> Result<(), String> {
    if payload.html.len().saturating_add(payload.css.len()) > MAX_EXPORT_PAYLOAD_BYTES {
        return Err("导出内容过大（超过 80 MB），已取消导出。".to_string());
    }
    let css_lower = payload.css.to_ascii_lowercase();
    if css_lower.contains("</style") {
        return Err("导出样式包含非法闭合标签，已取消导出。".to_string());
    }
    if contains_forbidden_html_tag(&payload.html) {
        return Err("导出内容包含受禁止的脚本或元标签，已取消导出。".to_string());
    }
    Ok(())
}

pub fn build_standalone_html(
    title: &str,
    css: &str,
    body_html: &str,
    pdf_landscape: bool,
    pdf_page_numbers: bool,
) -> String {
    let mut extra_print_css = String::new();
    if pdf_landscape || pdf_page_numbers {
        let size_rule = if pdf_landscape {
            "size: A4 landscape;"
        } else {
            "size: A4 portrait;"
        };
        let margin_rule = if pdf_page_numbers {
            "margin: 15mm 15mm 19mm 15mm;"
        } else {
            "margin: 15mm;"
        };
        // Page numbers are rendered via CDP Page.printToPDF footerTemplate (matching Electron);
        // omit @bottom-center here so Chromium 131+ never draws duplicate overlapping page numbers.
        extra_print_css = format!("\n@page {{ {} {} }}", size_rule, margin_rule);
    }
    format!(
        "<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"UTF-8\">\n\
         <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'\">\n\
         <title>{}</title>\n<style>{}{}</style>\n</head>\n<body>\n<article class=\"vditor-reset\">{}</article>\n</body>\n</html>\n",
        escape_html(title),
        css,
        extra_print_css,
        body_html
    )
}

pub fn export_html_file(target: &Path, title: &str, payload: &ExportPayload) -> Result<(), String> {
    validate_export_payload(payload)?;
    let full = build_standalone_html(title, &payload.css, &payload.html, false, false);
    atomic_write(target, full.as_bytes(), false)
}

pub fn export_docx_file(
    target: &Path,
    markdown: &str,
    doc_path: Option<&str>,
    title: &str,
) -> Result<(), String> {
    let doc_dir = doc_path.and_then(|p| Path::new(p).parent());
    let bytes = markdown_to_docx(markdown, doc_dir, title)?;
    atomic_write(target, &bytes, false)
}

/// Export PDF or PNG via an isolated hidden WebView2 window with scripts disabled,
/// strict navigation lockdown, new-window denial, and NavigationCompleted synchronization.
#[cfg(windows)]
pub async fn export_rendered_file(
    app: &AppHandle,
    kind: &str,
    target: &Path,
    title: &str,
    payload: &ExportPayload,
    landscape: bool,
    page_numbers: bool,
    webview_data_dir: Option<std::path::PathBuf>,
) -> Result<(), String> {
    validate_export_payload(payload)?;
    let token = Uuid::new_v4().simple().to_string();
    let html = build_standalone_html(title, &payload.css, &payload.html, landscape, page_numbers);

    let label = format!("mddoc-export-{}", &token[..12]);
    let expected_url_str = format!("http://mddoc-export.localhost/{}.html", token);
    let url: url::Url = expected_url_str
        .parse()
        .map_err(|e| format!("导出地址无效：{}", e))?;
    let blank_url: url::Url = "about:blank"
        .parse()
        .map_err(|e| format!("初始地址无效：{}", e))?;
    let nav_url = url.clone();
    let nav_blank = blank_url.clone();

    // P1-1 fix: Start on about:blank so WebView2 settings (disable JS / WebMessage / DevTools)
    // and handlers are installed BEFORE ExportPageStore is populated and navigated.
    let mut win_builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank_url))
        .title("MdDoc Export")
        .inner_size(EXPORT_VIEWPORT_WIDTH, 900.0)
        .visible(false)
        .skip_taskbar(true)
        .on_navigation(move |u| u == &nav_url || u == &nav_blank);
    if let Some(dir) = webview_data_dir {
        win_builder = win_builder.data_directory(dir);
    }
    let win = win_builder
        .build()
        .map_err(|e| format!("无法创建离屏导出窗口：{}", e))?;

    let store = app.state::<ExportPageStore>();
    let target_buf = target.to_path_buf();
    let kind_owned = kind.to_string();
    let result = run_webview2_export(
        &win,
        &store,
        &token,
        html,
        &kind_owned,
        &target_buf,
        landscape,
        page_numbers,
        &expected_url_str,
    )
    .await;

    let _ = win.destroy();
    if let Ok(mut g) = store.pages.lock() {
        g.remove(&token);
    }
    result
}

#[cfg(not(windows))]
pub async fn export_rendered_file(
    _app: &AppHandle,
    _kind: &str,
    _target: &Path,
    _title: &str,
    _payload: &ExportPayload,
    _landscape: bool,
    _page_numbers: bool,
    _webview_data_dir: Option<std::path::PathBuf>,
) -> Result<(), String> {
    Err("PDF/PNG 离屏导出仅支持 Windows WebView2。".to_string())
}

#[cfg(windows)]
fn parse_layout_content_height(json: &str) -> Option<f64> {
    serde_json::from_str::<serde_json::Value>(json)
        .ok()
        .and_then(|v| {
            v.get("cssContentSize")
                .or_else(|| v.get("contentSize"))
                .and_then(|s| s.get("height"))
                .and_then(|h| h.as_f64())
        })
        .filter(|h| h.is_finite() && *h > 0.0)
}

#[cfg(windows)]
async fn wait_for_layout_stabilization(win: &tauri::WebviewWindow) -> Option<f64> {
    use std::sync::mpsc;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows_core::{HSTRING, PCWSTR};

    tokio::time::sleep(Duration::from_millis(80)).await;
    let mut prev_height: Option<f64> = None;
    let mut stable_streak = 0u8;

    for _ in 0..8 {
        let (mtx, mrx) = mpsc::channel::<Option<f64>>();
        let dispatched = win
            .with_webview(move |wv| unsafe {
                let Ok(core) = wv.controller().CoreWebView2() else {
                    let _ = mtx.send(None);
                    return;
                };
                let tx_cb = mtx.clone();
                let handler =
                    CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |res, json| {
                        let h = if res.is_ok() {
                            parse_layout_content_height(&json)
                        } else {
                            None
                        };
                        let _ = tx_cb.send(h);
                        Ok(())
                    }));
                let method_h = HSTRING::from("Page.getLayoutMetrics");
                let params_h = HSTRING::from("{}");
                if core
                    .CallDevToolsProtocolMethod(
                        PCWSTR(method_h.as_ptr()),
                        PCWSTR(params_h.as_ptr()),
                        &handler,
                    )
                    .is_err()
                {
                    let _ = mtx.send(None);
                }
            })
            .is_ok();
        if !dispatched {
            break;
        }
        let measured = tokio::task::spawn_blocking(move || {
            mrx.recv_timeout(Duration::from_millis(600)).ok().flatten()
        })
        .await
        .ok()
        .flatten();
        if let Some(h) = measured {
            if let Some(prev) = prev_height {
                if (h - prev).abs() <= 0.5 {
                    stable_streak += 1;
                    if stable_streak >= 1 {
                        return Some(h);
                    }
                } else {
                    stable_streak = 0;
                }
            }
            prev_height = Some(h);
        }
        tokio::time::sleep(Duration::from_millis(75)).await;
    }
    prev_height
}

#[cfg(windows)]
#[allow(clippy::too_many_arguments)]
async fn run_webview2_export(
    win: &tauri::WebviewWindow,
    store: &ExportPageStore,
    token: &str,
    html: String,
    kind: &str,
    target: &Path,
    landscape: bool,
    page_numbers: bool,
    expected_url: &str,
) -> Result<(), String> {
    use std::sync::mpsc;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE,
        COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::{
        CallDevToolsProtocolMethodCompletedHandler, NavigationCompletedEventHandler,
        NewWindowRequestedEventHandler, PrintToPdfCompletedHandler,
    };
    use windows_core::{Interface, HSTRING, PCWSTR, PWSTR};

    // First harden WebView2 settings on about:blank (disable JS, deny new windows),
    // THEN populate ExportPageStore and navigate once to expected_url.
    let (nav_tx, nav_rx) = mpsc::channel::<Result<(), String>>();
    let expected = expected_url.to_string();
    let pages_arc = store.pages.clone();
    let tok_owned = token.to_string();
    win.with_webview(move |wv| {
        unsafe {
            let core = match wv.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    let _ = nav_tx.send(Err(format!("获取 WebView2 核心失败：{}", e)));
                    return;
                }
            };
            if let Ok(settings) = core.Settings() {
                let _ = settings.SetIsScriptEnabled(false);
                let _ = settings.SetAreDefaultScriptDialogsEnabled(false);
                let _ = settings.SetIsWebMessageEnabled(false);
                let _ = settings.SetAreDevToolsEnabled(false);
            }
            let mut nw_token = 0i64;
            let nw_handler = NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(a) = args {
                    let _ = a.SetHandled(true);
                }
                Ok(())
            }));
            let _ = core.add_NewWindowRequested(&nw_handler, &mut nw_token);

            let tx_nav = nav_tx.clone();
            let expected_for_cb = expected.clone();
            let mut nav_token = 0i64;
            let nav_handler = NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                // Ignore any completion callback for the initial about:blank navigation.
                if let Some(wv_sender) = sender {
                    let mut src_ptr = PWSTR::null();
                    if wv_sender.Source(&mut src_ptr).is_ok() && !src_ptr.is_null() {
                        let current_src = webview2_com::take_pwstr(src_ptr);
                        if current_src != expected_for_cb {
                            return Ok(());
                        }
                    }
                }
                let ok = args
                    .map(|a| {
                        let mut flag = windows_core::BOOL(0);
                        a.IsSuccess(&mut flag).is_ok() && flag.as_bool()
                    })
                    .unwrap_or(false);
                let _ = tx_nav.send(if ok {
                    Ok(())
                } else {
                    Err("导出页面加载失败。".to_string())
                });
                Ok(())
            }));
            if let Err(e) = core.add_NavigationCompleted(&nav_handler, &mut nav_token) {
                let _ = nav_tx.send(Err(format!("注册导出加载监听失败：{}", e)));
                return;
            }

            // Publish HTML only after WebView2 script/message isolation is fully active.
            match pages_arc.lock() {
                Ok(mut g) => {
                    g.insert(tok_owned, html);
                }
                Err(_) => {
                    let _ = nav_tx.send(Err("导出状态锁异常".to_string()));
                    return;
                }
            }

            let url_h = HSTRING::from(expected);
            if let Err(e) = core.Navigate(PCWSTR(url_h.as_ptr())) {
                let _ = nav_tx.send(Err(format!("加载导出页面失败：{}", e)));
            }
        }
    })
    .map_err(|e| format!("访问 WebView2 失败：{}", e))?;

    tokio::task::spawn_blocking(move || {
        nav_rx
            .recv_timeout(Duration::from_secs(20))
            .map_err(|_| "导出页面加载超时，请重试。".to_string())?
    })
    .await
    .map_err(|e| format!("导出加载任务异常：{}", e))??;

    // Poll layout metrics until embedded base64 fonts/images settle (bounded ~700ms cap).
    let settled_height = wait_for_layout_stabilization(win).await;

    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    let kind_str = kind.to_string();
    let target_path = target.to_path_buf();
    let temp_pdf_holder: Arc<Mutex<Option<std::path::PathBuf>>> = Arc::new(Mutex::new(None));
    let temp_pdf_for_cleanup = temp_pdf_holder.clone();

    win.with_webview(move |wv| {
        let send_err = |msg: String| {
            let _ = tx.send(Err(msg));
        };
        unsafe {
            let core = match wv.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    send_err(format!("获取 WebView2 核心失败：{}", e));
                    return;
                }
            };

            if kind_str == "pdf" {
                // Primary path: Chromium CDP Page.printToPDF so `pageNumber / totalPages` footer
                // renders identically to Electron without leaking internal mddoc-export URLs.
                let footer_tpl = if page_numbers {
                    "<div style=\"width:100%;font-size:9px;color:#666;text-align:center;font-family:'Segoe UI','Microsoft YaHei',sans-serif;\"><span class=\"pageNumber\"></span> / <span class=\"totalPages\"></span></div>"
                } else {
                    "<div></div>"
                };
                let cdp_params = serde_json::json!({
                    "landscape": landscape,
                    "displayHeaderFooter": page_numbers,
                    "printBackground": true,
                    "preferCSSPageSize": true,
                    "paperWidth": 8.27,
                    "paperHeight": 11.69,
                    "marginTop": 0.55,
                    "marginBottom": if page_numbers { 0.72 } else { 0.55 },
                    "marginLeft": 0.6,
                    "marginRight": 0.6,
                    "headerTemplate": "<div></div>",
                    "footerTemplate": footer_tpl
                })
                .to_string();

                let core_fallback = core.clone();
                let env_fallback = wv.environment().clone();
                let target_for_cdp = target_path.clone();
                let temp_holder_fb = temp_pdf_holder.clone();
                let tx_cdp = tx.clone();

                let cdp_pdf_handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                    move |cdp_res, cdp_json| {
                        if cdp_res.is_ok() {
                            if let Some(b64_str) = serde_json::from_str::<serde_json::Value>(&cdp_json)
                                .ok()
                                .and_then(|v| {
                                    v.get("data").and_then(|d| d.as_str()).map(|s| s.to_string())
                                })
                            {
                                match base64::engine::general_purpose::STANDARD.decode(&b64_str) {
                                    Ok(pdf_bytes) => {
                                        let _ = tx_cdp.send(atomic_write(&target_for_cdp, &pdf_bytes, false));
                                        return Ok(());
                                    }
                                    Err(e) => {
                                        let _ = tx_cdp.send(Err(format!("PDF 数据解码失败：{}", e)));
                                        return Ok(());
                                    }
                                }
                            }
                        }

                        // Fallback to ICoreWebView2_7::PrintToPdf if CDP Page.printToPDF is unavailable.
                        let core7: ICoreWebView2_7 = match core_fallback.cast() {
                            Ok(c) => c,
                            Err(e) => {
                                let _ = tx_cdp.send(Err(format!("当前 WebView2 版本不支持 PDF 导出：{}", e)));
                                return Ok(());
                            }
                        };
                        let env6: ICoreWebView2Environment6 = match env_fallback.cast() {
                            Ok(e) => e,
                            Err(e) => {
                                let _ = tx_cdp.send(Err(format!("获取 WebView2 打印设置接口失败：{}", e)));
                                return Ok(());
                            }
                        };
                        let settings = match env6.CreatePrintSettings() {
                            Ok(s) => s,
                            Err(e) => {
                                let _ = tx_cdp.send(Err(format!("创建打印设置失败：{}", e)));
                                return Ok(());
                            }
                        };
                        let _ = settings.SetOrientation(if landscape {
                            COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
                        } else {
                            COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
                        });
                        let _ = settings.SetShouldPrintBackgrounds(true);
                        let _ = settings.SetShouldPrintHeaderAndFooter(false);
                        let _ = settings.SetPageWidth(8.27);
                        let _ = settings.SetPageHeight(11.69);
                        let _ = settings.SetMarginTop(0.55);
                        let _ = settings.SetMarginBottom(if page_numbers { 0.72 } else { 0.55 });
                        let _ = settings.SetMarginLeft(0.6);
                        let _ = settings.SetMarginRight(0.6);

                        let temp_pdf = target_for_cdp.with_extension(format!(
                            "pdf.{}.tmp",
                            &Uuid::new_v4().simple().to_string()[..8]
                        ));
                        if let Ok(mut g) = temp_holder_fb.lock() {
                            *g = Some(temp_pdf.clone());
                        }
                        let temp_hstr = HSTRING::from(temp_pdf.as_os_str());
                        let target_final = target_for_cdp.clone();
                        let temp_clone = temp_pdf.clone();
                        let tx_done = tx_cdp.clone();

                        let handler = PrintToPdfCompletedHandler::create(Box::new(move |res, ok| {
                            if res.is_err() || !ok {
                                let _ = std::fs::remove_file(&temp_clone);
                                let _ = tx_done.send(Err("PDF 渲染失败，请重试。".to_string()));
                                return Ok(());
                            }
                            let write_res = match std::fs::read(&temp_clone) {
                                Ok(bytes) => atomic_write(&target_final, &bytes, false),
                                Err(e) => Err(format!("读取生成的 PDF 失败：{}", e)),
                            };
                            let _ = std::fs::remove_file(&temp_clone);
                            let _ = tx_done.send(write_res);
                            Ok(())
                        }));

                        if let Err(e) = core7.PrintToPdf(PCWSTR(temp_hstr.as_ptr()), &settings, &handler) {
                            let _ = std::fs::remove_file(&temp_pdf);
                            let _ = tx_cdp.send(Err(format!("启动 PDF 导出失败：{}", e)));
                        }
                        Ok(())
                    },
                ));

                let pdf_method = HSTRING::from("Page.printToPDF");
                let pdf_params = HSTRING::from(cdp_params);
                if let Err(e) = core.CallDevToolsProtocolMethod(
                    PCWSTR(pdf_method.as_ptr()),
                    PCWSTR(pdf_params.as_ptr()),
                    &cdp_pdf_handler,
                ) {
                    send_err(format!("调用 PDF 导出失败：{}", e));
                }
            } else if kind_str == "png" {
                let core_for_shot = core.clone();
                let target_final = target_path.clone();
                let tx_done = tx.clone();
                let fallback_height = settled_height.unwrap_or(1200.0);
                let metrics_handler =
                    CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |res, json| {
                        if res.is_err() {
                            let _ = tx_done.send(Err("读取导出页面尺寸失败。".to_string()));
                            return Ok(());
                        }
                        let raw_height = parse_layout_content_height(&json).unwrap_or(fallback_height);
                        if raw_height > MAX_PNG_HEIGHT {
                            let _ = tx_done.send(Err(format!(
                                "文档过长（约 {} px），PNG 导出限制为 {} 像素。请改用 PDF。",
                                raw_height.ceil() as u64,
                                MAX_PNG_HEIGHT as u64
                            )));
                            return Ok(());
                        }
                        let height = raw_height.ceil().max(200.0);

                        let params = serde_json::json!({
                            "format": "png",
                            "captureBeyondViewport": true,
                            "clip": {
                                "x": 0,
                                "y": 0,
                                "width": EXPORT_VIEWPORT_WIDTH as u32,
                                "height": height,
                                "scale": 1
                            }
                        })
                        .to_string();
                        let method_h = HSTRING::from("Page.captureScreenshot");
                        let params_h = HSTRING::from(params);
                        let tx_shot = tx_done.clone();
                        let target_shot = target_final.clone();

                        let shot_handler =
                            CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                                move |sres, sjson| {
                                    if sres.is_err() {
                                        let _ = tx_shot.send(Err("截取 PNG 长图失败。".to_string()));
                                        return Ok(());
                                    }
                                    let b64 = serde_json::from_str::<serde_json::Value>(&sjson)
                                        .ok()
                                        .and_then(|v| {
                                            v.get("data").and_then(|d| d.as_str()).map(|s| s.to_string())
                                        });
                                    let Some(b64_str) = b64 else {
                                        let _ = tx_shot.send(Err("PNG 截图数据为空。".to_string()));
                                        return Ok(());
                                    };
                                    match base64::engine::general_purpose::STANDARD.decode(&b64_str) {
                                        Ok(png_bytes) => {
                                            let _ = tx_shot.send(atomic_write(&target_shot, &png_bytes, false));
                                        }
                                        Err(e) => {
                                            let _ = tx_shot.send(Err(format!("PNG 解码失败：{}", e)));
                                        }
                                    }
                                    Ok(())
                                },
                            ));

                        if let Err(e) = core_for_shot.CallDevToolsProtocolMethod(
                            PCWSTR(method_h.as_ptr()),
                            PCWSTR(params_h.as_ptr()),
                            &shot_handler,
                        ) {
                            let _ = tx_done.send(Err(format!("调用 PNG 截图失败：{}", e)));
                        }
                        Ok(())
                    }));

                let m_method = HSTRING::from("Page.getLayoutMetrics");
                let m_params = HSTRING::from("{}");
                if let Err(e) = core.CallDevToolsProtocolMethod(
                    PCWSTR(m_method.as_ptr()),
                    PCWSTR(m_params.as_ptr()),
                    &metrics_handler,
                ) {
                    send_err(format!("读取页面排版尺寸失败：{}", e));
                }
            } else {
                send_err("不支持的导出格式。".to_string());
            }
        }
    })
    .map_err(|e| format!("访问 WebView2 失败：{}", e))?;

    let res = tokio::task::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(30))
            .map_err(|_| "导出超时，请重试。".to_string())?
    })
    .await
    .map_err(|e| format!("导出任务异常：{}", e))?;

    if res.is_err() {
        if let Ok(mut g) = temp_pdf_for_cleanup.lock() {
            if let Some(p) = g.take() {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standalone_html_escapes_title_and_enforces_strict_csp() {
        let html = build_standalone_html("<script>x</script>", "body{}", "<p>ok</p>", false, true);
        assert!(html.contains("<title>&lt;script&gt;x&lt;/script&gt;</title>"));
        assert!(html.contains("script-src 'none'"));
        assert!(html.contains("15mm 15mm 19mm 15mm"));
        assert!(!html.contains("@bottom-center"), "must not duplicate CDP footerTemplate page numbers");
        assert!(!html.contains("<title><script>"));
    }

    #[test]
    fn rejects_style_breakout_and_meta_refresh_while_allowing_quoted_attribute_literals() {
        let bad_css = ExportPayload {
            html: "<p>ok</p>".into(),
            css: "body{}</style><meta http-equiv=\"refresh\" content=\"0;url=https://evil.invalid\">".into(),
            title: None,
        };
        assert!(validate_export_payload(&bad_css).is_err());

        let bad_html = ExportPayload {
            html: "<meta http-equiv=\"refresh\" content=\"0;url=https://evil.invalid\">".into(),
            css: "body{}".into(),
            title: None,
        };
        assert!(validate_export_payload(&bad_html).is_err());

        let safe_attr = ExportPayload {
            html: "<p><a href=\"https://example.com\" title=\"防范 <script> 与 <meta> 注入\">说明</a></p>".into(),
            css: "body{}".into(),
            title: None,
        };
        assert!(validate_export_payload(&safe_attr).is_ok());
    }
}
