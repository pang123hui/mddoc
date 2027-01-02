#[cfg(not(windows))]
use tauri::AppHandle;
#[cfg(not(windows))]
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnsavedCloseChoice {
    Save,
    Discard,
    Cancel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExternalConflictChoice {
    Overwrite,
    SaveAs,
    Cancel,
}

#[cfg(windows)]
mod imp {
    use super::{ExternalConflictChoice, UnsavedCloseChoice};
    use tauri::{AppHandle, Manager};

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
    const ID_OVERWRITE: i32 = 101;
    const ID_SAVE_AS: i32 = 102;
    const TDF_ALLOW_DIALOG_CANCELLATION: u32 = 0x0008;
    const TD_WARNING_ICON: isize = 0xFFFF;
    const MB_YESNOCANCEL: u32 = 0x0000_0003;
    const MB_ICONWARNING: u32 = 0x0000_0030;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;

    fn wide_nul(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn main_hwnd(app: &AppHandle) -> isize {
        app.get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
            .unwrap_or(0)
    }

    fn show_three_button_task_dialog(
        hwnd_parent: isize,
        window_title: &str,
        instruction: &str,
        content: &str,
        buttons_spec: [(i32, &str); 3],
        default_button: i32,
    ) -> Option<i32> {
        let title_w = wide_nul(window_title);
        let instr_w = wide_nul(instruction);
        let content_w = wide_nul(content);
        let b0_w = wide_nul(buttons_spec[0].1);
        let b1_w = wide_nul(buttons_spec[1].1);
        let b2_w = wide_nul(buttons_spec[2].1);

        let buttons = [
            TaskDialogButton {
                n_button_id: buttons_spec[0].0,
                psz_button_text: b0_w.as_ptr(),
            },
            TaskDialogButton {
                n_button_id: buttons_spec[1].0,
                psz_button_text: b1_w.as_ptr(),
            },
            TaskDialogButton {
                n_button_id: buttons_spec[2].0,
                psz_button_text: b2_w.as_ptr(),
            },
        ];

        unsafe {
            let comctl = ComctlModule(LoadLibraryW(wide_nul("comctl32.dll").as_ptr()));
            if comctl.0 == 0 {
                return None;
            }
            let proc = GetProcAddress(comctl.0, b"TaskDialogIndirect\0".as_ptr());
            if proc.is_null() {
                return None;
            }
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
                n_default_button: default_button,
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
                Some(pressed)
            } else {
                None
            }
        }
    }

    pub fn prompt_unsaved_close_native(
        app: &AppHandle,
        display_name: &str,
        full_path: Option<&str>,
    ) -> UnsavedCloseChoice {
        let hwnd = main_hwnd(app);
        let instr = format!("是否保存对“{}”的修改？", display_name);
        let content = match full_path {
            Some(p) if !p.is_empty() => format!("{}\n\n如果不保存，最近的修改将丢失。", p),
            _ => "如果不保存，最近的修改将丢失。".to_string(),
        };
        if let Some(pressed) = show_three_button_task_dialog(
            hwnd,
            "关闭未保存文档",
            &instr,
            &content,
            [(IDYES, "保存(&S)"), (IDNO, "不保存(&N)"), (IDCANCEL, "取消")],
            IDYES,
        ) {
            return match pressed {
                IDYES => UnsavedCloseChoice::Save,
                IDNO => UnsavedCloseChoice::Discard,
                _ => UnsavedCloseChoice::Cancel,
            };
        }

        let title_w = wide_nul("关闭未保存文档");
        let path_note = full_path
            .filter(|p| !p.is_empty())
            .map(|p| format!("\n路径：{}", p))
            .unwrap_or_default();
        let fallback_w = wide_nul(&format!(
            "文档“{}”有未保存修改。{}\n\n点击「是」保存并关闭；点击「否」不保存直接关闭；点击「取消」返回继续编辑。",
            display_name, path_note
        ));
        let res = unsafe {
            MessageBoxW(
                hwnd,
                fallback_w.as_ptr(),
                title_w.as_ptr(),
                MB_YESNOCANCEL | MB_ICONWARNING | MB_SETFOREGROUND,
            )
        };
        match res {
            IDYES => UnsavedCloseChoice::Save,
            IDNO => UnsavedCloseChoice::Discard,
            _ => UnsavedCloseChoice::Cancel,
        }
    }

    pub fn prompt_external_conflict_native(app: &AppHandle, missing: bool) -> ExternalConflictChoice {
        let hwnd = main_hwnd(app);
        let title = if missing {
            "原文件已删除或移动"
        } else {
            "文件已被其他程序修改"
        };
        let instr = if missing {
            "原文件在磁盘上已被删除或移动。"
        } else {
            "磁盘上的文件已被其他程序修改。"
        };
        let content = if missing {
            "当前编辑内容仍完整保留。可在原路径重新创建文件，或另存到其他位置。"
        } else {
            "直接覆盖前会自动保留一份 .bak 备份文件；也可选择「另存为」保存到新位置。"
        };
        let overwrite_label = if missing { "重新创建(&R)" } else { "覆盖(&O)" };
        if let Some(pressed) = show_three_button_task_dialog(
            hwnd,
            title,
            instr,
            content,
            [
                (ID_OVERWRITE, overwrite_label),
                (ID_SAVE_AS, "另存为(&A)…"),
                (IDCANCEL, "取消"),
            ],
            IDCANCEL,
        ) {
            return match pressed {
                ID_OVERWRITE => ExternalConflictChoice::Overwrite,
                ID_SAVE_AS => ExternalConflictChoice::SaveAs,
                _ => ExternalConflictChoice::Cancel,
            };
        }

        let title_w = wide_nul(title);
        let fallback_w = wide_nul(&format!(
            "{}\n{}\n\n点击「是」{}；点击「否」另存为新文件；点击「取消」放弃本次保存。",
            instr,
            content,
            if missing { "重新创建" } else { "覆盖原文件" }
        ));
        let res = unsafe {
            MessageBoxW(
                hwnd,
                fallback_w.as_ptr(),
                title_w.as_ptr(),
                MB_YESNOCANCEL | MB_ICONWARNING | MB_SETFOREGROUND,
            )
        };
        match res {
            IDYES => ExternalConflictChoice::Overwrite,
            IDNO => ExternalConflictChoice::SaveAs,
            _ => ExternalConflictChoice::Cancel,
        }
    }
}

#[cfg(windows)]
pub use imp::{prompt_external_conflict_native, prompt_unsaved_close_native};

#[cfg(not(windows))]
pub fn prompt_unsaved_close_native(
    app: &AppHandle,
    display_name: &str,
    full_path: Option<&str>,
) -> UnsavedCloseChoice {
    let label = full_path.unwrap_or(display_name);
    let want_save = app
        .dialog()
        .message(format!(
            "文档“{}”有未保存修改。\n点击「保存并关闭」将先保存再关闭；点击「继续选择」可选择不保存或取消。",
            label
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
        .message(format!("确认放弃“{}”的未保存修改并直接关闭？", label))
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

#[cfg(not(windows))]
pub fn prompt_external_conflict_native(app: &AppHandle, missing: bool) -> ExternalConflictChoice {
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
    if proceed {
        ExternalConflictChoice::Overwrite
    } else {
        ExternalConflictChoice::Cancel
    }
}
