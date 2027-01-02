# MdDoc 当前跨电脑交接：源码拉取与本机构建

> 当前跨电脑接续唯一入口。`0.3.39` 及更早的历史阶段交接已归档至 [docs/archive/HANDOFF_HISTORY.md](docs/archive/HANDOFF_HISTORY.md)；早先的 `HANDOFF_HOME_0.3.7.md` 与 `HANDOFF_HOME_0.3.8.md` 已移除（需要时通过 Git 历史查阅）。

## 跨电脑接手与构建标准步骤

- 关闭正在运行的 MdDoc，**在 `git pull` 之前**将现有 `dist\win-unpacked\data`（含 `preferences.json`、`recovery.json`、`webview2/`）备份到仓库之外；`dist/`、`data/`、`test-output/`、`node_modules/`、`src-tauri/target/`、`src-tauri/gen/` 均不提交、不跨机自动同步。
- 核对当前分支、远端和工作区状态后执行 `git pull --ff-only`；如遇本地冲突或分叉先停止核对，不使用强制 reset/clean 覆盖。
- 本机需 Windows x64、官方 Node.js ≥ 22.12.0（推荐 24 LTS）、npm ≥ 10 以及官方 **Rust stable MSVC 工具链**（`https://rustup.rs/`），双击根目录 `build-update.bat` 或按顺序运行 `npm ci` → `npm run verify` → `npm run pack` 完成单文件便携版构建与安全替换（已构建好的便携包运行无需 Node.js 或 Rust，仅需 Windows 系统自带 Edge WebView2 Runtime；无 WebView2 环境可通过 `npm run pack:electron` 构建兼容回退包）。
- 打包自动保留现有 `data`（自动跳过旧版 Electron 遗留 `data/session/` 死缓存与孤儿 `.tmp`）及不冲突的额外文件，旧构建送入回收站，检测到运行中的 `MdDoc.exe` 会停止替换；历史 `test-output/` 暂存目录可通过 `npm run clean:test-output`（支持 `--dry-run`）安全清理。

## 2027-01-02 全栈安全可靠性加固、双壳导出对齐、原文视口语法着色与 Tauri 冒烟门禁（源码 0.5.2，记录日期 UTC+08:00）

- **改造内容**：
  - [src-tauri/src/lib.rs](src-tauri/src/lib.rs)、[src-tauri/src/state.rs](src-tauri/src/state.rs)、[src-tauri/src/menu.rs](src-tauri/src/menu.rs) 与 [src-tauri/src/win_dialogs.rs](src-tauri/src/win_dialogs.rs)：抽离原生菜单与 Win32 `TaskDialogIndirect` 三按钮对话框模块（按活动文档类型/只读态动态启停菜单项、补充 `F11` 全屏切换、补齐「覆盖 / 另存为 / 取消」外部修改冲突选择与分层未保存关闭提示）；保存/另存为统一用 `symlink_metadata` 拒绝悬空或普通符号链接、在规范化真实路径后复核原文件冲突，并统一拦截编码后超 12 MiB / 会话超 48 MiB 的 Markdown 与原文写入；外部监控补充符号链接逃逸拦截与最多 3 次指纹撕裂读复核；关闭链路增加 `close_requested` 重入防护、`close_seq` 纪元绑定的 2500 ms 超时看门狗、`ProcessFailedEventHandler` 崩溃兜底、后台草稿失败重排与 `BusyGuard` RAII 守卫；启动期延迟激活窗口坐标追踪消除无变更写盘；外链打开统一封堵 `tauri.localhost` / `mddoc-doc.localhost` / `mddoc-export.localhost` 内部伪域名。
  - [src-tauri/src/export_service.rs](src-tauri/src/export_service.rs)、[src-tauri/src/export_docx.rs](src-tauri/src/export_docx.rs)、[src/export-service.js](src/export-service.js)、[src/ui/export-pipeline.js](src/ui/export-pipeline.js) 与 [src/ui/export-content.css](src/ui/export-content.css)：双壳导出统一拦截覆盖任何已打开标签源文件；Rust 离屏导出视口对齐 `1040 px`、引入 CDP `Page.getLayoutMetrics` 排版高度稳定检测，并改用 CDP `Page.printToPDF` `footerTemplate` 单份渲染页码（移除重复的 `@bottom-center` 并使用跳过引号属性值的危险标签扫描器）；Rust Word 导出补齐顶层 `:::callout` 琥珀色提示框、基于 `pulldown_cmark` 权威引用表的前向引用保留、按内容比例列宽、安全外链、缺失图 `[Alt]` 文本回退及 XML 1.0 `\u{FFFE}`/`\u{FFFF}` 过滤；前端导出 `[TOC]` 过滤引用/提示块标题并剥离 `.katex-mathml` 防重，无序任务列表抑制多余圆点。
  - [src/ui/cm6/raw-highlight.js](src/ui/cm6/raw-highlight.js)、[src/ui/cm6/index.js](src/ui/cm6/index.js)、[src/ui/cm6/live-preview.js](src/ui/cm6/live-preview.js)、[src/ui/cm6/line-status-gutter.js](src/ui/cm6/line-status-gutter.js)、[src/ui/document-history.js](src/ui/document-history.js)、[src/ui/mermaid-view.js](src/ui/mermaid-view.js)、[src/ui/tauri-bridge.js](src/ui/tauri-bridge.js) 与 [src/ui/renderer.js](src/ui/renderer.js)：新增 `.c`/`.h`/`.json` 原文模式视口级离线语法着色；修复只读模式 `Tab`/`Shift+Tab` 焦点陷阱与关闭查找栏时屏幕外光标防跳屏/防误输入保护；渲染块内仅对显式 `http(s)` 锚点触发浏览器确认以避免相对链接误解析；提示块内 Mermaid 图表支持悬停矢量放大；CM6 单步变更增量经完备 4 段校验后直传历史记录，提示块引用签名缓存感知代码围栏与多行续行。
  - [scripts/build.js](scripts/build.js)、[scripts/tauri-smoke.js](scripts/tauri-smoke.js)、[scripts/pack-rust.js](scripts/pack-rust.js)、[src-tauri/Cargo.toml](src-tauri/Cargo.toml) 与回归脚本/多语言文档：`build.js` 支持直接从 Cargo `.crate`（USTAR/PAX）缓存包离线提取上游许可证并以 `writeFileIfChanged` 保护增量编译缓存；`Cargo.toml` 移除移动端冗余 `staticlib`/`cdylib` 目标；新增 `npm run test:tauri-smoke` 并在 `pack-rust` 替换 `dist/` 前强制执行；将 `resource-check`、`unified-toolbar-check` 与 `search-close-viewport` 迁移至 CM6 选择器，同步升级 5 语种 README、`CHANGELOG.md`、`PERFORMANCE.md` 与 `AGENTS.md` 至 `0.5.2`。
- **评审、验证与 `dist` 更新结果**：
  - 独立安全与架构代码评审（`2 P0 / 6 P1 / 5 P2`）全量修复后，`npm run verify` `6/6` 全通过（`test:release` `0.5.2`、`build` `784` 条 Rust/前端许可、Node 单元 `512/512`、Rust 单元 `24/24`、`test:integration` `17/17`、`test:performance-budget` 通过），`13` 项专项 Electron 回归全部通过。
  - `npm run pack` 构建并通过双轮 `test:tauri-smoke` 实机冒烟后更新正式 `dist/`（保留原有 `data/`，旧版送入回收站；同步重制 `docs/assets/screenshots/*.png` 4 张 `1400×900` `0.5.2` 实机截图并校准 5 语种 README）：`dist\win-unpacked\MdDoc.exe` 为 **`7,184,384` B（`6.85 MiB`）**（SHA-256 `9E4C79EDCF0C1291D563A0441D3F071922EE85BE09C78677B99A93BAFFB619FF`），`dist\MdDoc-0.5.2-Windows-x64.zip` 为 **`3,874,995` B（`3.70 MiB`）**（SHA-256 `46BB8553A6E7F4D55600BCDA6B6FAA0ECEB28E0BAE8D9F9A24558A5EF68C2507`）。

## 2026-12-29 便携数据目录闭环、偏好纪元互斥锁、单文件冗余资产剥离与跨壳门禁补齐（源码 0.5.1，记录日期 UTC+08:00）

- **改造内容**：
  - [src-tauri/src/lib.rs](src-tauri/src/lib.rs)、[src-tauri/src/state.rs](src-tauri/src/state.rs) 与 [src-tauri/src/export_service.rs](src-tauri/src/export_service.rs)：主窗口与离屏导出窗口 `WebviewWindowBuilder` 统一绑定 `.data_directory(data_dir.join("webview2"))`；`resolve_data_dir()` 对 `MDDOC_TEST_DATA` 规范化绝对路径并在隔离测试模式下跳过全局单实例互斥锁；为 `preferences.json` 增设 `prefs_epoch` + `Mutex<u64>` 单调落盘锁、事务性写盘失败内存回滚与启动孤儿 `.tmp` 清理；所有 `flush_recovery_now_sync` 纳入 `recovery_io_lock`；`mddoc_bootstrap` 首屏返回后异步触发文件监控，`mddoc_change` 仅在 `dirty` 翻转时锁外更新窗口标题；`may_leave_doc` 改用 Windows 原生单次三按钮确认框（`TaskDialogIndirect` + `FreeLibrary` RAII 守卫与 `MessageBoxW` 回退）。
  - [scripts/build.js](scripts/build.js)、[scripts/pack-rust.js](scripts/pack-rust.js)、[src-tauri/tauri.conf.json](src-tauri/tauri.conf.json)、[src-tauri/build.rs](src-tauri/build.rs) 与 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)：将 Tauri `frontendDist` 切换至纯净 `src-tauri/gen/frontend-dist`（剥离 `cm6/` 未打包源码与后端 `help-data*`/`changelog.txt` 三重重复嵌入），生成精确包含前端与 `Cargo.lock` Rust crate 许可的 `src-tauri/gen/help/help-data-rust.json.gz`（支持 `--rust-help-only` 在 `cargo test --locked` 解压缓存后二次刷新）；`copyPortableRustData` 自动跳过旧版 Electron `data/session/` 死缓存与孤儿 `.tmp`。
  - [scripts/release-consistency-check.js](scripts/release-consistency-check.js)、[scripts/verify.js](scripts/verify.js)、[scripts/update-windows.js](scripts/update-windows.js)、[scripts/clean-test-output.js](scripts/clean-test-output.js)、[scripts/build-lock.js](scripts/build-lock.js) 与 [.github/workflows/ci.yml](.github/workflows/ci.yml)：`test:release` 同步核验 `Cargo.toml`、`Cargo.lock`、`tauri.conf.json` 与 `package-lock.json` 版本；`verify`（6/6）、GitHub CI 与 `build-update.bat` 全面接入 `cargo test --lib --locked` 与 Rust 工具链前置检查；新增受 `build.lock` 与保留备份保护的 `npm run clean:test-output` 工具及对应单元测试。
- **评审、验证与 `dist` 更新结果**：
  - 独立代码评审（0 P0 / 4 P1 / 6 P2）全量修复后，复跑 `npm run verify` 6/6 全通过（`test:release` `0.5.1`、`build`、Node 单元 `510/510`、Rust 单元 `19/19`、`test:integration` `17/17`、`test:performance-budget` `12/12`）。
  - `npm run pack` 更新正式 `dist/`：单文件 `MdDoc.exe` 由 `8.19 MiB` 降至 **`6.78 MiB`**，便携 `MdDoc-0.5.1-Windows-x64.zip` 由 `5.07 MiB` 降至 **`3.66 MiB`**；二进制扫描确认零冗余 `help-data.json`/`cm6/index.js` 嵌入，隔离实机启动确认 `data/webview2` 自动创建且退出无残留进程。
  - 双远端同步：内网 `origin/main` 直接推送，公网 `github/main` 经 `node scripts/sync-github.js --push` 树审计与隐私扫描通过后匿名同步。

## 2026-12-27 编辑器内核换代 CodeMirror 6 与桌面壳切换 Rust + Tauri 2（源码 0.4.0 – 0.5.0，记录日期 UTC+08:00）

- **改造脉络**：
  - `0.4.0`（提交 `57e80eb`、`e8a8b0d`）：以 `src/ui/cm6/` CodeMirror 6 视口虚拟化引擎全面替换 Vditor 4 + GopherJS Lute，统一即时渲染、Markdown 源码与 `.txt`/`.c`/`.h`/`.json` 原文模式，独立 `src/ui/export-pipeline.js` 安全导出管线；`1MiB.md` 直接即时渲染，编辑同步提速 661×。
  - `0.5.0`（提交 `bdeccba`–`f4627c3`）：新增 `src-tauri/` 纯 Rust + Tauri 2 原生单文件便携壳与 `src/ui/tauri-bridge.js` 适配层，实现 29 个来源校验命令、`mddoc-doc` 每文档 UUID 隔离协议、无锁防抖恢复、两阶段文件监控、原生 `.docx` 导出与 WebView2 离屏无脚本 PDF/PNG 导出，便携包由 `~138 MiB` 降至单文件 `~8.2 MiB` EXE（详见 `CHANGELOG.md` 与 `PERFORMANCE.md`）。

## 2026-12-22 侧边栏空间优化、大纲过滤与标题跳转、源码定位、正则查找替换及导出优化（源码 0.3.50，记录日期 UTC+08:00）

- **改造内容**：
  - [src/ui/outline-controller.js](src/ui/outline-controller.js)、[src/ui/command-palette.js](src/ui/command-palette.js)、[src/ui/index.html](src/ui/index.html)、[src/ui/style.css](src/ui/style.css)、[src/ui/renderer.js](src/ui/renderer.js) 与 [src/main.js](src/main.js)：拆出独立大纲控制器，新增侧边栏大纲关键词/层级快速过滤与一键清空，并在视图菜单和命令面板新增「跳转到标题（`Ctrl+Shift+O`）」（含 `scrollIntoView` 后刷新手动跳转保护窗口、焦点无回滚聚焦与跨文档状态清理）；收紧侧边栏上方留白并将 `RECENT`（最近打开）改为默认折叠、点击展开、鼠标移开自动折叠以最大化大纲显示空间。
  - [src/ui/source-navigation.js](src/ui/source-navigation.js)、[src/ui/code-analysis.js](src/ui/code-analysis.js) 与 [src/ui/raw-assist.js](src/ui/raw-assist.js)：源码与原文模式底栏实时显示光标行号、列号与选区字数，新增「跳转到行（`Ctrl+G`）」对话框并定点关闭 Vditor `inline-code` 的 `Ctrl+G` 冲突热键；为 V8/Node 24 短 JSON 报错补充优先线性行列定位器（防止内容片段劫持），并在报错条增加「定位错误」一键跳转按钮。
  - [src/ui/document-search.js](src/ui/document-search.js) 与 [src/ui/document-search.css](src/ui/document-search.css)：`Ctrl+F` 仅在活动编辑器聚焦时自动带入单行选中文本，新增可选正则表达式查找与 `$1`/`$&`/`$$`/`$<name>` 捕获组替换（保留流式 UTF-8 字节预算、低代理安全零宽推进、140 ms 正则输入防抖、1500 ms 多匹配扫描超时与纯中文语法错误提示）。
  - [src/ui/export-pipeline.js](src/ui/export-pipeline.js)、[src/export-service.js](src/export-service.js) 与 [src/export-docx.js](src/export-docx.js)：HTML 导出 `<title>` 在清理后自动取首个 `H1`（剥离 `.katex-mathml`）或文档名并转义；导出菜单增加序列号防竞态的持久化偏好 `pdfLandscape` / `pdfPageNumbers`（同步覆盖 `@page` 底边距 `19mm` 与待提交偏好合并）；Word 导出补齐东亚默认字体（微软雅黑）与无序列表 GFM 任务复选框（`☑`/`☐`，抑制重复圆点并排除有序/引用/粗体误判）。
  - 测试与文档：新增 [test/outline-controller.test.js](test/outline-controller.test.js)、[test/source-navigation.test.js](test/source-navigation.test.js) 与 [test/outline-search-nav.electron.js](test/outline-search-nav.electron.js)（注册 `test:outline-search-nav`），更新 `chrome-layout`、`renderer-composition`、`raw-assist`、`document-search`、`code-analysis`、`export-docx`、`export-window` 与 `scripts/memory-profile-rich.js`，同步升级 `package.json`、`package-lock.json`、`README.md`、4 份 `docs/i18n/README.*.md`、`CHANGELOG.md` 与 `VALIDATION.md` 至 `0.3.50`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 源码门禁（独立评审全部 2 P0 / 9 P1 / 5 P2 修复后）：`npm run verify` 5/5 通过（发布一致性 `0.3.50`、`build` `549` 条许可、单元 `614/614`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；专项回归 `test:outline-search-nav`、`test:outline-navigation`、`test:palette`、`test:search`、`search-dense`、`replace-capacity`、`test:code-raw`（复跑 25/25）、`test:layout`、`test:chrome-layout`、`test:composition`（23/23）与 `test:tabs-undo`（25/25）全通过。
  - 候选包 `pack-b1e7b9d6-6b33-4384-aaea-b1a5e22eae0a` 一次性通过隔离 `exit-processes`（`2/2`）、`test:integration`（`17/17`）、`test:outline-search-nav` 与 `test:chrome-layout`；已 `--activate` 更新正式 `dist/`：ZIP `146,685,245` B，`MdDoc.exe` `249,836,032` B，`app.asar` `18,683,551` B，`win-unpacked`（不含 `data`）`23` 个文件合计 `342,773,025` B，`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `75` 个文件保留，旧版本送入回收站。
  - 已激活正式 `dist\win-unpacked\MdDoc.exe` 隔离回归一次性全部通过：`exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`，HTML `512,673` B / PDF `106,217` B / PNG `40,243` B / DOCX `9,493` B）、`test:outline-search-nav` 与 `test:chrome-layout`；`dist/` 产物仅保留于本机不入库。

## 2026-12-19 缺陷修复、性能优化与正式 dist 构建（源码 0.3.48，记录日期 UTC+08:00）

- **改造内容**：
  - 详见提交 `2596051` 与 `CHANGELOG.md` 的 `0.3.48` 条目：偏好队列改为队列级 `pendingPrefsDeltas` 并修退出刷盘丢变更、导出异步写盘透传 `shouldAbort`、DOCX 图片路径去重缓存（上限 32 MiB）并保留 `toPNG()` 重编码、原子备份改用 `copyFileSync` 与独立容错清理、`line-status.js` 补齐 `\u200b`/`CRLF` 双端偏移映射与源码差量更新及重绑清理、`line-diff.js` 改用 `Int32Array`、`document-statistics.js` 增加非空白快速路径、`document-search.js` 大文档防抖与竞态守卫、`document-search-paint.js` 缓存祖先并暴露 `measureSourceTop`、`chrome-layout.js` 拖拽 `rAF` 合帧与单击不固化默认值、`renderer.js` 原地更新标签保焦点与 `confirmedTheme` 回滚、多图合并插入、`close-flush` 清理提示并复用基线、Windows 另存为目录大小写比较等。
  - 同步升级 `package.json`、`package-lock.json`、`README.md`、`docs/i18n/README.{en,zh-TW,ja,ko}.md` 与 `CHANGELOG.md` 至 `0.3.48`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 源码门禁（提交 `2596051`）：独立 `code-reviewer` 复核并全量修复后，`npm run verify` 5/5 通过（发布一致性、`build` `549` 条许可证条目、单元 `599/599`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`MDDOC_TEST_HIDDEN=1` 顺序通过 `line-status`、`document-search`、`search-dense`、`replace-capacity`、`chrome-layout`、`tabs-undo`、`external-refresh` 与 `exit-processes` 专项回归（评审修复后复跑前 4 项均通过）。升版后 `npm run test:release` 通过（`0.3.48`），`changelog.test.js` + `release-consistency.test.js` `11/11` 通过。
  - 候选包 `pack-e49fe699-9931-41bf-be6a-bf5ab8d52472` 通过隔离 `exit-processes.electron.js`（`2/2`，`remaining: []`）与 `test:integration`（`17/17`，HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,509` B）；已 `--activate` 更新正式 `dist/`：ZIP `146,671,328` B，`MdDoc.exe` `249,836,032` B，`app.asar` `18,633,254` B，`win-unpacked`（不含 `data`）`23` 个文件合计 `342,719,504` B，`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `76` 个文件保留，旧版本送入回收站。
  - 已激活正式 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，`remaining: []`）与 `test:integration`（`17/17`，HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,508` B）全部通过；上述性能优化尚未做真实大文档前后计时对比，`dist/` 产物仅保留于本机且不纳入 Git。

## 2026-12-16 渲染模块化拆分、偏好异步序列化、缺陷修复与右键标签菜单（源码 0.3.47，记录日期 UTC+08:00）

- **改造内容**：
  - [src/ui/chrome-layout.js](src/ui/chrome-layout.js)、[src/ui/external-sync.js](src/ui/external-sync.js)、[src/ui/composition-guard.js](src/ui/composition-guard.js) 与 [src/ui/index.html](src/ui/index.html)：从 [src/ui/renderer.js](src/ui/renderer.js) 拆出侧边栏/顶栏/阅读排版与防抖拖拽控制器（含按 key 序列化的偏好失败回滚与 `dispose` 完整解绑）、外部变更状态机及中文输入法组合守护模块，新增 [test/chrome-layout.test.js](test/chrome-layout.test.js) 并迁移 [test/external-refresh-renderer.test.js](test/external-refresh-renderer.test.js) 与 [test/renderer-composition.test.js](test/renderer-composition.test.js) 为模块直测。
  - [src/ui/renderer.js](src/ui/renderer.js)：修复 `:::callout` 深色主题代码高亮切换与主题切换失败回滚、源码切回富文本时复用已水合 DOM 的主题上下文同步、标签关闭与切换文档时清理 callout 引用缓存，以及组合输入活跃期禁止右键 `.document-tab` 弹出原生菜单破坏候选字；[src/ui/external-sync.js](src/ui/external-sync.js) 加固版本号乱序防护、`retained` LRU 顺序淘汰、取消重载恢复异常转入 `uncertain` 锁定与 `retryUncertain` 防重入。
  - [src/main.js](src/main.js) 与 [src/preload.js](src/preload.js)：`preferences` / `clear-recent` 经统一单尾队列串行异步写盘，消除 `finally` 链误判导致的饿死与未捕获拒绝风险；并发 `remember()` 递增 epoch 时保留最新 `recent` 自动重试，`flushWindowState()` 在退出前对未落盘偏好挂起标脏同步兜底；`choose-images` 拒绝文件夹、图片路径改以 `realFolder` 拼接；新增原生标签右键菜单 `tab-context-menu`（关闭/关闭其他/复制路径/资源管理器定位）。
  - [scripts/build.js](scripts/build.js)、[scripts/release-consistency-check.js](scripts/release-consistency-check.js)、多语言 README 与单测：去除构建脚本重复许可证序列化；`test:release` 新增跳过 CRLF 围栏与行内代码块后的相对链接/截图/越界校验；新增 [test/prefs-queue.test.js](test/prefs-queue.test.js) 与 [test/tab-context-menu.test.js](test/tab-context-menu.test.js)，同步 `README.md`、`docs/i18n/README.*.md`、`CHANGELOG.md`、`package.json` 与 `package-lock.json` 至 `0.3.47`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 源码门禁：经独立 `code-reviewer` 复核并全量修复后，`npm run verify` 5/5 通过（`test:release` `0.3.47`、`build` `549` 条许可证条目、单元 `597/597`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`MDDOC_TEST_HIDDEN=1` 顺序通过 `test:composition`、`test:external-refresh`、`test:tabs-undo`、`test:callout`、`test:callout-images`、`test:layout`、`open-preferences-failure`、`save-preferences-failure` 与 `exit-processes` 共 9 项 Electron 回归。
  - 候选包 `pack-b7f88e25-156d-40e6-b3d1-2a42a9510852` 通过暂存版 `exit-processes.electron.js`（`2/2`，`remaining: []`）与 `test:integration`（`17/17`）；已 `--activate` 更新正式 `dist/`：ZIP `146,667,974` B，`MdDoc.exe` `249,836,032` B，`app.asar` `18,620,419` B，`win-unpacked`（不含 `data`）`23` 个文件合计 `342,705,079` B，`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `76` 个文件完整保留，旧版本送入回收站。
  - 已激活正式 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，`remaining: []`）与 `test:integration`（`17/17`，导出 HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,508` B）全部通过；真实系统 Windows IME 候选交互仍与隐藏窗口 CDP 测试区分，`dist/` 产物仅保留于本机且不纳入 Git。

## 2026-12-14 多语言 README 同步、高频桌面交互与双远端工程收尾（源码 0.3.46，记录日期 UTC+08:00）

- **改造内容**：
  - [docs/i18n/](docs/i18n/)、[scripts/release-consistency-check.js](scripts/release-consistency-check.js) 与 [test/release-consistency.test.js](test/release-consistency.test.js)：将 `README.en.md`、`README.zh-TW.md`、`README.ja.md`、`README.ko.md` 同步升级至 `0.3.46` 并补齐 `0.3.44`–`0.3.46` 功能与快捷键；扩展 `test:release` 自动核验 `docs/i18n/README.*.md` 首行版本和当前 ZIP 包名；在 `package.json` 注册 `test:chrome-layout`。
  - [src/main.js](src/main.js)、[src/preload.js](src/preload.js)、[src/ui/index.html](src/ui/index.html)、[src/ui/style.css](src/ui/style.css) 与 [src/ui/renderer.js](src/ui/renderer.js)：持久化 `sidebarHidden` 并为“显示/隐藏侧边栏”和“折叠/展开顶部栏”绑定快捷键（`CmdOrCtrl+Alt+B` / `CmdOrCtrl+Alt+H`）；支持标签鼠标中键关闭、溢出时滚轮横向滚动与“关闭其他标签”（`close-other-documents`）；最近打开扩展至全部 10 条滚动展示、新增 `#clear-recent`（`clear-recent`）一键清空，点击已删除的最近文件时提示并自动从 `preferences.recent` 移除。
  - [.github/workflows/ci.yml](.github/workflows/ci.yml)、[scripts/sync-github.js](scripts/sync-github.js) 与 [test/sync-github.test.js](test/sync-github.test.js)：新增 GitHub Actions Windows 验证工作流（`test:release`、`build`、`test:ci`）；新增双远端同步脚本与单测，在执行公开 `commit-tree` 同步前审计被跟踪目录边界、50 MiB 文件上限及新增差异敏感特征。
  - 测试与文档：扩展 [test/chrome-layout.electron.js](test/chrome-layout.electron.js) 覆盖快捷键注册、`sidebarHidden` 重启持久化、中键关闭/滚轮横向滚动/关闭其他标签及失效最近记录移除与清空，同步更新 `package.json`、`package-lock.json`、`README.md` 与 `CHANGELOG.md` 至 `0.3.46`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 源码门禁：`npm run test:release` 通过（`0.3.46`）；`npm run verify` 5/5 全通过（单元测试 `583/583`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`npm run test:chrome-layout`、`npm run test:tabs-undo`（`25/25`）、`npm run test:document-bar`、`npm run test:unified-toolbar`（`9/9`）、`npm run test:layout`、`npm run test:palette`、`node test/exit-processes.electron.js`（`2/2`）与 `test/sync-github.test.js`（`3/3`，工作区差异隐私自检 0 命中）全通过。
  - 候选包 `pack-3d25d599-c462-4b94-a820-73d25ca6d9ad` 通过 `exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`）与 `test:chrome-layout`；已执行 `--activate` 更新正式 `dist/`（由 `0.3.45` 升至 `0.3.46`）：ZIP `146,662,201` B（SHA-256 `58a31bd288a1f2783240f46c66b8fa5754aac1316ce92cb97ea8155988f06ffd`），`app.asar` `18,597,069` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 含 `data` 合计 `353,771,506` B，`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `75` 个文件逐文件 SHA-256 100% 一致（`DATA_MISMATCH=0`）。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，退出码 `0`，无活子进程残留）、`test:integration`（`17/17`，导出 HTML `512,673` B / PDF `106,209` B / PNG `40,243` B / DOCX `9,509` B 文件头核验有效）与 `test:chrome-layout` 全通过；工作区改动保留未提交、未推送。

## 2026-12-14 恢复草稿异步写盘与退出兜底（源码 0.3.45，记录日期 UTC+08:00）

- **改造内容**：
  - [src/file-utils.js](src/file-utils.js)：新增并导出 `atomicWriteAsync(file, bytes, { shouldAbort })`，支持基于 `fs.promises` 的异步临时文件写入、原子重命名与中止后临时文件清理。
  - [src/close-controller.js](src/close-controller.js) 与 [src/main.js](src/main.js)：`recordRecovery()` 防抖到期后改为通过 `runRecoveryAsync()` 执行串行异步写盘（合并在途并发请求并以 `recoveryEpoch` / `closing` 守卫防止旧快照覆盖）；`completeClose()` 在清理 `recovery.json` 前先调用 `abortPendingRecovery()` 并等待 `waitRecoveryIdle()` 落定，避免关闭清理后在途异步写入回魂；`will-quit` 在非干净退出且存在未落盘/待重试脏草稿时同步调用 `writeRecovery()` 兜底。
  - 测试与文档：补充 [test/file-utils.test.js](test/file-utils.test.js)、[test/close-recovery-failure.test.js](test/close-recovery-failure.test.js) 与 [test/close-exit-resilience.test.js](test/close-exit-resilience.test.js)（共新增 4 项单测），同步更新 `package.json`、`package-lock.json`、`README.md` 与 `CHANGELOG.md` 至 `0.3.45`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 源码门禁：`npm run test:release` 通过（`0.3.45`）；`npm run verify` 5/5 全通过（单元测试 `579/579`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`npm run test:tabs-undo`（`25/25`）、`test/close-recovery-failure.electron.js`、`test/close-partial-save.electron.js` 与 `test/exit-processes.electron.js`（`2/2`）全通过。
  - 候选包 `pack-54970e43-80da-4b69-9b08-1d995cb5180c` 通过 `exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`）与 `test/close-recovery-failure.electron.js`；已执行 `--activate` 更新正式 `dist/`（由 `0.3.44` 升至 `0.3.45`）：ZIP `146,660,700` B，`app.asar` `18,592,661` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 含 `data` 合计 `353,765,856` B（候选纯运行时 `342,675,177` B），`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `75` 个文件逐文件 SHA-256 100% 一致（`DATA_MISMATCH=0`）。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，退出码 `0`，无活子进程残留）、`test:integration`（`17/17`，导出 HTML `512,673` B、PDF `106,209` B、PNG `40,243` B、DOCX `9,508` B）与 `test/close-recovery-failure.electron.js` 全通过。

## 2026-12-14 侧边栏调宽、顶部折叠与监听/构建加固（源码 0.3.44，记录日期 UTC+08:00）

- **改造内容**：
  - [src/window-state.js](src/window-state.js)、[src/ui/index.html](src/ui/index.html)、[src/ui/style.css](src/ui/style.css)、[src/ui/renderer.js](src/ui/renderer.js) 与 [src/main.js](src/main.js)：新增侧边栏拖拽调宽分隔条 `#sidebar-resizer`（净占位 `0px`，拖拽区域置于侧边栏右缘避免遮挡主区/标签栏；默认 `235px`、最小 `180px`、最大 `480px` 且保留主编辑区至少 `480px`，双击恢复默认，支持键盘微调并持久化 `sidebarWidth`）；新增顶部 `<header>` 折叠切换（标签栏按钮、视图菜单与命令面板入口，折叠态在标签栏显示侧边栏切换按钮并持久化 `headerCollapsed`）。
  - [src/external-file-monitor.js](src/external-file-monitor.js) 与 [src/main.js](src/main.js)：`loadFile()`、`save()` 与外部重载确认后向监控器传递 `diskFingerprint`，无指纹变动且非缺损/异常态时跳过打开与切回窗口的整文件重读与重复哈希；收口主进程四处 `_bl` 字节缓存统计为 `docByteLength()` / `sessionBytes()`。
  - [scripts/pack.js](scripts/pack.js)、[test/pack.test.js](test/pack.test.js) 与 [test/exit-processes.electron.js](test/exit-processes.electron.js)：PowerShell 进程列表输出改用 `MDDOC_PROCESS_JSON_BEGIN` / `MDDOC_PROCESS_JSON_END` 起止标记与 `parseProcessListOutput()` 严格解析（`stdio` 设 `input: ''`），抵御本机外部钩子向 `stdout` 追加诊断行导致的 JSON 解析中断。
  - 测试与文档：新增 [test/chrome-layout.electron.js](test/chrome-layout.electron.js)，补充 [test/window-state.test.js](test/window-state.test.js)、[test/external-file-monitor.test.js](test/external-file-monitor.test.js)，适配 [test/document-drop.test.js](test/document-drop.test.js) VM 切片，并同步升级 `package.json`、`package-lock.json`、`README.md` 与 `CHANGELOG.md` 至 `0.3.44`。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - 定稿源码门禁：`npm run test:release` 通过（`0.3.44`）；`npm run verify` 全通过（单元测试 `575/575`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`test:layout`、`test:document-bar`、`test:unified-toolbar`（`9/9`）、`test:toolbar`、`test:outline-navigation`、`test:external-refresh`（`25/25`）、`test/chrome-layout.electron.js` 与 `test/exit-processes.electron.js`（`2/2`）全部通过。
  - 候选包 `pack-017e1c98-e8c7-4c50-9ce4-105fa5e4fae3` 通过 `exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`）与 `test/chrome-layout.electron.js`；已执行 `--activate` 更新正式 `dist/`（由 `0.3.43` 升至 `0.3.44`）：ZIP `146,659,588` B，`app.asar` `18,589,156` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 含 `data` 合计 `353,761,888` B（候选纯运行时 `342,671,209` B），`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `75` 个文件完整保留（`preferences.json` 与 14 个 `session\` 文件于 `10:08:40`–`10:08:57` 激活前发生过一次桌面会话更新，激活时 `pack-preservation` 校验全部通过）。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，退出码 `0`，无活子进程残留）、`test:integration`（`17/17`，导出 HTML `512,673` B、PDF `106,209` B、PNG `40,243` B、DOCX `9,509` B）与 `test/chrome-layout.electron.js` 全通过；工作区改动保留未提交、未推送。

## 2026-12-13 阶段二架构拆解与脚本归档（源码 0.3.43，记录日期 UTC+08:00）

- **改造内容**：
  - [src/close-controller.js](src/close-controller.js)、[src/export-service.js](src/export-service.js) 与 [src/main.js](src/main.js)：抽出主进程关闭状态机（`createCloseController`，将 `close-ready` 与 `closeWithoutRenderer` 统一收口为 `completeClose({ fromRenderer })`）与离屏导出服务（`createExportService`）。
  - [src/ui/export-pipeline.js](src/ui/export-pipeline.js)、[src/ui/renderer.js](src/ui/renderer.js) 与 [src/ui/index.html](src/ui/index.html)：抽出渲染端导出流水线（`MdDocExport.create` 与并发调度 `mapConcurrent`），将 `index.html` 整理为多行可读结构并按 `defer` 顺序引入 `export-pipeline.js`，同时保留 `window.cssForExport`、`prepareExport` 与 `renderCalloutPreview` 既有契约。
  - [scripts/archive/](scripts/archive/) 与 [scripts/archive/README.md](scripts/archive/README.md)：将 52 个已暂停的早期实验脚本（46 个 `webview2-*` 与 6 个 `incremental-serialization-*`）从 `scripts/` 归档，并同步更新 [prototypes/webview2/engine-check.js](prototypes/webview2/engine-check.js) 与 [PERFORMANCE.md](PERFORMANCE.md) 中的历史路径引用。
  - 测试去脆弱化与 Stage 2C 决策：将 7 项依赖源码正则/VM 切片的单元测试（`test/export-window.test.js`、`test/close-recovery-failure.test.js`、`test/external-close-order.test.js`、`test/close-exit-resilience.test.js`、`test/serialization-cache-review.test.js`、`test/ui-chinese-errors.test.js`、`test/perf-optimizations.test.js`）迁移或适配为直接模块 `require()` 调用；阶段 2C 经 KISS/YAGNI 评估决定**不新增自定义前端 JS 打包器**（`src/ui/` 自有脚本以 `<script defer>` 原生加载、`domInteractive` 已处于轻量区间，打包器会引入开发/运行构建分叉与 `app.asar` 重复体积）。
- **验证、评审与 `dist` 激活结果（已更新正式 `dist`）**：
  - 独立代码评审（`code-reviewer`）后修复并复验：`npm run test:release` 通过（`0.3.43`）；`npm run verify` 全通过（单元测试 `572/572`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`node scripts/long-paragraph-export-check.js --colon-only`（`elapsedMs: 71`）、`test:help`、`test:layout`、`test/exit-processes.electron.js`（`2/2`）、`test/close-partial-save.electron.js`、`test/close-recovery-failure.electron.js` 全通过。
  - 候选包 `pack-5599228d-cddd-4ec3-b433-64957e0399c2` 通过 `exit-processes.electron.js`（`2/2`，`remaining: []`）与 `test:integration`（`17/17`）；已执行 `--activate` 更新正式 `dist/`：ZIP `146,668,186` B，`app.asar` `18,580,034` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 合计 `353,787,324` B，`locales` 2 个（`en-US.pak`、`zh-CN.pak`），原有 `data` 76 个文件完整保留。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，退出码 `0`，无活子进程残留）与 `test:integration`（`17/17`，导出 HTML `512,674` B、PDF `106,214` B、PNG `40,125` B、DOCX `9,508` B）一次性通过。

## 2026-12-13 阶段一轻量高收益优化（源码 0.3.42，记录日期 UTC+08:00）

- **改造内容**：
  - [src/window-state.js](src/window-state.js) 与 [src/main.js](src/main.js)：新增主题底色匹配（`themeBackgroundColor`：`dark` `#202521` / `light` `#f5f3ee`，同步于 `preferences` 切换）、多显示器可见边界与标题栏可达校验（`normalizeWindowState`）及最小化/全屏跳过规则（`captureWindowState`）；可见启动等待 350ms 稳定基线再激活记录，避免无操作启动误写 `preferences.json`，`will-quit` 同步刷盘且仅在写盘成功后清除脏标记。
  - [src/main.js](src/main.js)：`mddoc://app/` 协议响应、`help`（`changelog` 与 `help-data.json.gz` 解压）以及 DOCX 导出图片读取全部改为异步；离屏 `exportDocument()` 增加 `render-process-gone` 与 `60s` 超时中断保护并在每个 `await` 与 `atomicWrite` 前检查 `assertActive()`，杜绝超时/崩溃后锁死 `busy` 或后台误写盘。
  - [src/ui/renderer.js](src/ui/renderer.js)：`cssForExport()` 与 `prepareExport()` 按规范化 `href` 去重、并发上限 6 并行编码，大小写不敏感跳过 `data:` URL，并以 `split().join()` 规避 `$&`/`$$` 模式替换问题。
  - 测试加固：新增 `test/window-state.test.js`（4 项），扩展 `test/export-window.test.js`（渲染进程崩溃/PDF 超时/PNG 延迟超时不写盘）与 `test/perf-optimizations.test.js`（CSS 与图片去重并发及 `$&` 保护），将 `scripts/integration.js` 首屏 Mermaid/KaTeX/代码块等待从 `2500ms` 盲等改为确定性条件等待（上限 15s）。
- **验证、评审与 `dist` 激活结果（已更新正式 `dist`）**：
  - 独立代码评审（`code-reviewer`）后修复并复验：`npm run test:release` 通过（`0.3.42`）；`npm run verify` 全通过（单元测试 `572/572`、`test:integration` `17/17`、`test:performance-budget` `12/12`）；`test:help`、`test:layout`、`test/preferences-refresh.electron.js`、`test/exit-processes.electron.js`（`2/2`）全通过。
  - 候选包 `pack-22e2a190-4a74-4e50-8993-33a0dfd2a99e` 通过 `exit-processes.electron.js`（`2/2`）与 `test:integration`（`17/17`）；已执行 `--activate` 更新正式 `dist/`：ZIP `146,665,201` B，`app.asar` `18,568,479` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 合计 `353,775,258` B，`locales` 2 个（`en-US.pak`、`zh-CN.pak`），原有 `data` 76 个文件完整保留。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（`2/2`，退出码 `0`，无活子进程残留）与 `test:integration`（`17/17`，导出 HTML `512,674` B）一次性通过。

## 2026-12-13 退出链路加固与僵尸进程检测修复（源码 0.3.41，记录日期 UTC+08:00）

- **问题排查结论**：
  - 机器上残留的 `PID 44556`（`MdDoc.exe`）在 Windows 内核中为 `ThreadCount=0`、`HandleCount=0`、工作集 16–24 KB、`ExecutablePath=""` 的已终止僵尸进程壳（`EPROCESS` 存根，由外部句柄滞留），并非 `MdDoc` 活子进程；实测 `dist\win-unpacked\MdDoc.exe` 正常关闭后 4 个进程（Browser/GPU/Utility/Tab）均以退出码 0 完整退出。
- **修复内容**：
  - `src/main.js` / `src/preload.js` / `src/ui/renderer.js`：非主单实例 `app.exit(0)` 后跳过 `app.whenReady()` 窗口初始化；追踪 `rendererReady` 并通过新增 `closeWithoutRenderer()` 与 `close-cancel` 通道，保证渲染进程崩溃（`render-process-gone`）、已销毁或未就绪，以及渲染端忙锁（含主进程 `busy` 并发交错）/ 未完成输入法候选 / 早期未会话态关闭场景下不会永久阻塞关闭或锁死 `closeRequested`；`mayLeave` 异步期间若窗口已销毁则改走 `app.quit()`；`closing` 置位后阻止 `recordRecovery()` 重写草稿并在 `will-quit` 清理 `recoveryTimer`。
  - `scripts/pack.js`：`findBlockingProcesses()`（路径规范化为 `path.resolve` 后比对）与 `assertNotRunning()` 忽略 Windows 上无路径且 0 线程 0 句柄的已终止僵尸进程壳，同时继续对所有活进程（含无权限读取路径的高权限活进程）与目标目录内进程保持严格拦截。
  - 新增 `test/close-exit-resilience.test.js`（9 项单元）、`test/exit-processes.electron.js`（正常关闭与崩溃渲染进程后关闭真实子进程清空检查，清理竞态超时句柄），并在 `test/pack.test.js` 增补僵尸进程与活进程门禁单测。
- **验证与 `dist` 激活结果（已更新正式 `dist`）**：
  - `npm run test:release` 通过（`0.3.41`）；`npm run verify` 全通过：单元测试 565/565（原受 `PID 44556` 触发拦截失败的 `build-lock.test.js` 与 `update-windows.test.js` 恢复全过）、`test:integration` 17/17、`test:performance-budget` 12/12。
  - 源码关闭专项：`node test/exit-processes.electron.js`（2/2）、`node test/close-partial-save.electron.js`、`node test/close-recovery-failure.electron.js` 全通过。
  - 最终暂存候选 `pack-147f96ed-93b5-4f5e-8a03-0c6a86a95cb5` 通过 `exit-processes.electron.js`（2/2，`remaining: []`）与 `test:integration`（17/17）。
  - 已执行 `npm run pack -- --activate pack-147f96ed-93b5-4f5e-8a03-0c6a86a95cb5` 更新正式 `dist/`：ZIP `146,662,443` B，`app.asar` `18,560,003` B，`MdDoc.exe` `249,836,032` B，`win-unpacked` 合计 `353,765,835` B，`locales` 2 个（`en-US.pak`、`zh-CN.pak`），原有 `data` 76 个文件完整保留，旧版已送入回收站。
  - 最终已安装 `dist\win-unpacked\MdDoc.exe` 隔离回归：`exit-processes.electron.js`（2/2，退出码 0，无活子进程残留）与 `test:integration`（17/17，导出 HTML `512,674` B）一次性全通过。

## 2026-12-13 启动、包体与运行时性能优化（源码 0.3.40，记录日期 UTC+08:00）

- **产品优化**：
  - 启动并行预载与消除重复布局：`src/ui/index.html` 采用 `<script defer>` 并匹配 Vditor 加载契约预载 `zh_CN.js` / `lute.min.js`；`src/ui/renderer.js` 提前发起 `bootstrap`，在 `new Vditor` 前应用初始主题与阅读偏好并幂等化，去掉重复 `theme()` 切换，大纲改为单事件委托并复用 `sourcePosMirror` 测量节点；`editor-tools.js` / `help.js` / `command-palette.js` / `document-search-paint.js` 延迟非首屏实例与弹窗创建。
  - 包体与导出瘦身：`scripts/build.js` 在复制 `vditor/dist` 前清理旧目录并剔除未使用的 `mathjax`、`ts`、`types`、`*.d.ts`、`index.js`、`method.js`、`icons/material.js`、非 `zh_CN` i18n、未用 `highlight.js/styles` 及 KaTeX `.ttf`/`.woff`（保留全部扩展图表库、`method.min.js`、20 个 `.woff2` 与完整 549 条许可数据），同步精简 `katex.min.css` 只留 `.woff2`；`cssForExport()` 按需内联 KaTeX 并在失败/非 2xx 时清除缓存，`prepareExport()` 对无异步图表（含 `.language-markmap`）/公式（含 `.vditor-reset--error`）/代码文档跳过 800 ms 盲等。
  - 主进程优化与安全加固：`src/main.js` 复用同路径保存 `diskState` 结果避免二次全文件读盘和哈希计算（跨目录提示弹窗后主动失效），使用不可枚举引用缓存收敛多标签 `Buffer.byteLength` 会话汇总，`writeRecovery()` 改用 `doc.id` 匹配活动标签，本地图片响应 `mddoc://doc/` 异步读取，清理 `help` 死分支，补齐 `openWebLink()` URL 解析及凭据拒绝检查；`help.js` `destroy()` 失效在途请求。
- **验证与实包状态（未激活 `dist`）**：
  - 本机存在用户正在运行的 `MdDoc`（PID 44556），未关闭用户进程、未改动或激活 `dist`。
  - 源码回归：`npm run test:release` 通过；`npm run build` 通过（`src/ui/vendor` 535→75 文件，29.77→21.02 MB）；`npm run test:ci` 550/555 通过（5 项失败均为正在运行的 `MdDoc.exe` 触发 `build-lock.test.js` / `update-windows.test.js` 安全保护；新增 `test/perf-optimizations.test.js` 6/6 全通过）；`test:integration`（17/17）、`test:performance-budget`（12/12）、`test:help` 均通过（修复前另跑 `test:tabs-undo`、`test:external-refresh`、`test:local-link`、`test:outline-navigation`、`test:layout`、`test:palette`、`test:search`、`test:search-close`、`test:lazy-mermaid`、`test:code-copy`、`test:callout`、`test:callout-images`、`test:txt`、`test:code-raw`、`test:composition` 全通过）。
  - 隔离候选实包 `pack-bbfd9020-f28b-4b62-bae6-ecaeaafcf072`（`--stage-only`）：`app.asar` 18,556,790 B（−29.9%），ZIP 146,661,136 B，`win-unpacked` 342,663,950 B；使用候选 `MdDoc.exe` 在隔离 `MDDOC_TEST_DATA` 下通过 `test:integration`（17/17，导出 HTML 512,674 B）与 `test:performance-budget`（12/12）。
  - 换机或关闭正在运行的 `MdDoc` 后，可执行 `npm run pack -- --activate pack-bbfd9020-f28b-4b62-bae6-ecaeaafcf072` 或 `build-update.bat` 更新正式 `dist`。
