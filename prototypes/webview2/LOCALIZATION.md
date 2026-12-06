# 中文弹窗与提示（记录日期 2026-11-10）

本次修改应用提供的原生弹窗标题/正文、打开/另存/导出/插图选择器标题与类型说明、原生编辑菜单、前端桥接与纯文本粘贴提示。WebView2 使用 zh-CN 界面语言，不修改 Windows 设置或系统运行时。

UserMessages 仅在显示边界翻译内部错误和 HTML 导出警告，保留原有验证器、英文内部异常契约及容量限制。常见保存冲突、编码、会话容量、剪贴板、图片与导出失败有具体中文说明；未映射的系统异常显示中文说明和错误代码，不将原始路径或异常文字直接展示。Debug 诊断保留原始异常信息，不新增联网或持久化诊断日志。

未改动 MessageBox 的 Yes/No/Cancel、OK/Cancel 返回值、默认选择、恢复草稿决策或跨目录另存的默认“否”。Windows 文件选择器内部按钮、系统覆盖确认、操作系统与运行时在应用启动前显示的提示随系统语言，不能据此宣称跨所有 Windows 语言均已中文化。第三方许可证保留原文。

## 已完成的无窗口验证

- 独立 Debug 编译成功，0 警告、0 错误，输出在 test-output/webview2-localization，不覆盖正式或冻结构建。
- prototypes/webview2-localization-tests/run.ps1：34 项中文错误边界检查通过。
- node prototypes/webview2/localization-test.js：导出警告映射、异常输出边界、桥接/菜单文案与原有保守确认契约通过。
- menu-selection-test.js、bridge-shortcuts-test.js、adapt-ui-test.js、paste-focus-test.js 通过。
- git diff --check 通过。

这些检查没有访问系统剪贴板、没有启动 GUI，不能替代真实弹窗视觉、取消/关闭/恢复路径或最终打包验收。最终统一重建和 GUI 回归由协调任务执行；原有冻结构建的通过结果不能直接记为中文化构建结果。
