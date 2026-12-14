# MdDoc 当前跨电脑交接：源码拉取与本机构建

> 当前跨电脑接续唯一入口。`0.3.39` 及更早的历史阶段交接已归档至 [docs/archive/HANDOFF_HISTORY.md](docs/archive/HANDOFF_HISTORY.md)；早先的 `HANDOFF_HOME_0.3.7.md` 与 `HANDOFF_HOME_0.3.8.md` 已移除（需要时通过 Git 历史查阅）。

## 跨电脑接手与构建标准步骤

- 关闭正在运行的 MdDoc，**在 `git pull` 之前**将现有 `dist\win-unpacked\data`（及恢复草稿）备份到仓库之外；`dist/`、`data/`、`test-output/`、`node_modules/` 均不提交、不跨机自动同步。
- 核对当前分支、远端和工作区状态后执行 `git pull --ff-only`；如遇本地冲突或分叉先停止核对，不使用强制 reset/clean 覆盖。
- 本机需 Windows x64、官方 Node.js ≥ 22.12.0（推荐 24 LTS）与 npm ≥ 10，双击根目录 `build-update.bat` 或按顺序运行 `npm ci` → `npm run verify` → `npm run pack` 完成构建与安全替换（已构建好的便携包运行无需 Node.js）。
- 打包自动保留现有 `data` 与不冲突的额外文件，旧构建送入回收站，检测到运行中的 `MdDoc.exe` 会停止替换；历史 `scripts/portable-manifest.json` 与 `verify-portable.ps1` 仅对应 `0.3.10`，不用于新版验收。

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
