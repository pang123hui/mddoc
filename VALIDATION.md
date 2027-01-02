# MdDoc 验证记录

本文件按时间记录近期版本验证；标题不再跟随当前版本，历史章节保留当时的版本号和限制。`0.3.35` 及更早（含 `0.1.1`）的早期验证记录已归档至 [docs/archive/VALIDATION_HISTORY.md](docs/archive/VALIDATION_HISTORY.md)。

## 0.5.2 验证汇总（2027-01-02，记录日期 UTC+08:00）

- **独立代码评审与全量闭环修复**：经独立深度安全与架构代码审查，发现的 `2` 项 `P0`（关闭窗口重入自取消及 2500 ms 看门狗无 `close_seq` 纪元 ABA 竞态、`document-history.js` `knownDelta` 仅核验首字符导致局部失步时撤销历史损坏）、`6` 项 `P1`（后台草稿写盘失败未恢复 `recovery_dirty` 与紧急刷盘依赖布尔位、Rust PDF 同时注入 `@bottom-center` 与 CDP `footerTemplate` 双重页码、Rust Word 导出误将 `[0]: ...` 非引用段落跨分段重复渲染、`live-preview.js` 引用链接签名漏检围栏与多行续行、`validate_export_payload` 误杀属性值内 `<script`/`<meta` 字面量、悬空符号链接 `.exists()` 误判及双壳导出防覆盖已打开标签同步）与 `5` 项 `P2`（`tauri-smoke.js` 通配符/主窗口定位/子进程树兜底清理、`build.js` `.crate` tar USTAR/PAX 扩展头解析、`export_docx.rs` XML 1.0 `\u{FFFE}`/`\u{FFFF}` 过滤与 `tblW` 求和对齐、`BusyGuard` RAII 守卫与未保存关闭弹窗分层排版、`CHANGELOG.md` 单句拆分与 `test:search-close` 源码/原文滚出视口防吸键断言补齐）全部修复并增补单元测试。
- **源码跨壳门禁与 13 项专项回归**：评审修复后复跑 `npm run verify` `6/6` 全通过——发布文档与跨壳版本一致性（`0.5.2`）、离线资源构建（Electron 帮助 `607` 条、Tauri/Rust 精简帮助 `784` 条）、Node 单元测试 `512/512`、Rust 桌面壳单元测试 `24/24`（`--locked`，零警告）、Electron 集成测试 `17/17`（HTML `390,918` B / PDF `95,085` B / PNG `37,590` B / DOCX `9,555` B）、确定性性能预算通过（`1 MiB` 直接即时渲染，DOM `850` 节点）。`MDDOC_TEST_HIDDEN=1` 顺序通过 `13` 项专项 Electron 回归：`test:unified-toolbar`（`9/9`）、`test:search-close`（`6/6`）、`test:tabs-undo`（`25/25`）、`test:chrome-layout`、`test:outline-search-nav`、`test:callout`、`test:callout-images`、`test:copy-document`（`12/12`）、`test:code-raw`（`25/25`）、`test:local-link`（`7/7`）、`test:external-refresh`（`25/25`）、`test:composition`（`17/17`）与 `exit-processes.electron.js`（`2/2`，`remaining: []`）。
- **便携单文件构建、实机冒烟与 `dist/` 更新**：精简 `src-tauri/Cargo.toml` 为桌面所需 `crate-type = ["rlib"]` 并执行 `cargo clean --release` 消除残缺缓存、同步重制 4 张 `1400×900` 实机截图与 5 语种主页文档后，`npm run pack` 完成构建、暂存实机冒烟（`PID 8232`）与正式 `dist/` 替换（旧版送入回收站，原有 `data/` 完整保留）：`dist\win-unpacked\MdDoc.exe` 为 **`7,184,384` B（`6.85 MiB`）**（SHA-256 `9E4C79EDCF0C1291D563A0441D3F071922EE85BE09C78677B99A93BAFFB619FF`），`dist\MdDoc-0.5.2-Windows-x64.zip` 为 **`3,874,995` B（`3.70 MiB`）**（SHA-256 `46BB8553A6E7F4D55600BCDA6B6FAA0ECEB28E0BAE8D9F9A24558A5EF68C2507`，仅含 `MdDoc.exe`、`README.md`、`CHANGELOG.md`、`LICENSE`、`THIRD-PARTY-NOTICES.txt` 共 5 个文件，零 `data/` 泄露）；对已激活 `dist\win-unpacked\MdDoc.exe` 复跑 `npm run test:tauri-smoke`（`PID 40800`）确认便携 `data/webview2` 隔离初始化、优雅 `WM_CLOSE` 退出码 `0`、子进程树残留 `0` 且 UTF-8 BOM/CRLF 夹具字节零改动。说明：隐藏窗口自动化与冒烟校验不替代真实系统物理键鼠、原生三按钮弹窗点击与系统输入法候选验收，Word 导出仍将数学公式与 Mermaid 保留为源码。

## 0.5.1 验证汇总（2026-12-29，记录日期 UTC+08:00）

- **独立代码评审与全量修复**：经独立深度审查（核对 `tauri-2.13.1`、`wry-0.58.2`、`tauri-plugin-single-instance-2.5.5` 与 Win32 `RT_MANIFEST`），`P0 = 0`，发现的 `4` 项 `P1`（冷缓存首次构建 `--rust-help-only` 二次刷新、`clean-test-output` 构建锁与 `previous-release` 保留保护、偏好写盘失败内存与 `window_prefs_due` 事务回滚、`MDDOC_TEST_DATA` 绝对路径规范化与测试单实例隔离）及 `6` 项 `P2`（`flush_recovery_now_sync` 统一持 `recovery_io_lock`、`ComctlModule` `FreeLibrary` RAII 释放、`pack-rust` 前置 `assertNoLinks` 与 `src-tauri/gen` 祖先校验、扩展用户文档类型保护、`Cargo.lock` 版本核验与 `--locked` 构建、`CHANGELOG.md` 条目拆分）全部修复并增补单元测试。
- **源码与跨壳门禁**：`npm run verify` 6/6 全通过——发布文档与跨壳锁文件一致性（`0.5.1`）、离线资源构建（Electron 帮助 `607` 条、Tauri/Rust 精简帮助 `781` 条 / `137.9 KiB`、Tauri `frontendDist` `62` 文件 / `4.27 MiB`）、Node 单元测试 `510/510`、Rust 桌面壳单元测试 `19/19`（`--locked`）、Electron 集成测试 `17/17`、确定性性能预算 `12/12`。
- **便携单文件实包替换与隔离验收**：`npm run pack` 正式更新 `dist/`，`MdDoc.exe` 缩减至 `6.78 MiB`（较 `0.5.0` 的 `8.19 MiB` 减少 `17.3%`），`MdDoc-0.5.1-Windows-x64.zip` 缩减至 `3.66 MiB`（较 `0.5.0` 的 `5.07 MiB` 减少 `27.8%`），旧版 Electron 遗留 `data/session/` 与孤儿 `.tmp` 自动剥离（旧构建送入回收站，`preferences.json` 原样保留）。对 `dist\win-unpacked\MdDoc.exe` 字节扫描确认 `/vendor/help-data.json`、`/vendor/help-data.json.gz`、`/vendor/changelog.txt`、`/cm6/index.js` 均不再重复嵌入；在隔离 `MDDOC_TEST_DATA` 与 `MDDOC_TEST_HIDDEN=1` 下实机启动 `MdDoc.exe`，确认自动在便携 `data\webview2` 下建立 WebView2 运行数据且关闭后零残留进程。说明：隐藏窗口测试不替代真实系统物理键鼠、原生三按钮弹窗点击与系统输入法候选验收。

## 0.4.0 – 0.5.0 验证摘要（2026-12-27，记录日期 UTC+08:00）

- `0.4.0`（CodeMirror 6 内核换代）与 `0.5.0`（Rust + Tauri 2 单文件便携桌面壳迁移）均通过源码构建、Node/Electron 自动化回归、Rust 单元测试及同机三代打包态性能实测对比（详见 [PERFORMANCE.md](PERFORMANCE.md) 与 [CHANGELOG.md](CHANGELOG.md)）。

## 0.3.50 验证汇总（2026-12-22，记录日期 UTC+08:00）

- **独立代码评审与源码门禁**：独立评审发现的 2 项 P0（`Ctrl+G` 与 Vditor `inline-code` 冲突、`test:composition` 因 `RECENT` 默认折叠适配）、9 项 P1（含 `scrollIntoView` 同步布局耗尽保护窗口、PDF 偏好并发回滚、V8 JSON 报错内容劫持、源码选区焦点归属、正则防抖/低代理推进、大纲/源码导航释放引用、`RECENT` 失焦与触控边界）及 5 项 P2 全部修复并补齐测试后，`npm run verify` 5/5 全通过（发布一致性 `0.3.50`、`build` `549` 条许可证条目、单元 `614/614`、`test:integration` `17/17`、性能预算 `12/12`）；`MDDOC_TEST_HIDDEN=1` 顺序通过 `test:outline-search-nav`、`test:outline-navigation`（`completed: true`）、`test:palette`、`test:search`、`search-dense.electron.js`、`replace-capacity.electron.js`、`test:code-raw`（首跑 C 预览偶发 Worker 2s 超时，复跑 `25/25`）、`test:layout`、`test:chrome-layout`、`test:composition`（`23/23`）与 `test:tabs-undo`（`25/25`）。
- **便携包激活与验收**：最终候选 `pack-b1e7b9d6-6b33-4384-aaea-b1a5e22eae0a` 一次性通过隔离 `exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`，HTML `512,673` B / PDF `106,217` B / PNG `40,243` B / DOCX `9,494` B）、`test:outline-search-nav` 与 `test:chrome-layout`；已 `--activate` 更新正式 `dist/`：`MdDoc-0.3.50-Windows-x64.zip` 为 `146,685,245` B，`MdDoc.exe` `249,836,032` B，`app.asar` `18,683,551` B，`win-unpacked`（不含 `data`）`23` 个文件合计 `342,773,025` B，`locales` `2` 个（`en-US.pak`、`zh-CN.pak`），原有 `data` `75` 个文件完整保留，旧版送入回收站。
- **已激活正式包回归**：正式 `dist\win-unpacked\MdDoc.exe` 一次性通过隔离 `exit-processes.electron.js`（`2/2`，`remaining: []`）、`test:integration`（`17/17`，HTML `512,673` B / PDF `106,217` B / PNG `40,243` B / DOCX `9,493` B）、`test:outline-search-nav` 与 `test:chrome-layout`；说明：隐藏窗口自动化验收不替代真实系统物理快捷键与 IME 候选交互验收，`dist/` 仅留本机不入库。

## 0.3.49 验证汇总（2026-12-20，记录日期 UTC+08:00）

- **源码门禁与专项回归**：独立评审（环境无 `coderabbit` CLI，改为深度静态审查 + Node/Lute 复现）发现的 2 项主要问题（`headings()` 漏处理 `text_special`、`onInvalidate` 未同步清 `liveUnits`/`richText`/`cache`）及次要边界全部修复后，`npm run verify` 5/5 全通过（发布一致性 `0.3.49`、`build` `549` 条许可证条目、单元 `602/602`、`test:integration` `17/17`、性能预算 `12/12`）；`MDDOC_TEST_HIDDEN=1` 专项通过 `test:line-status`（`29/29`）与 `test:outline-navigation`（`completed: true`）。
- **便携包激活与验收**：`npm run pack` 生成并激活 `dist\MdDoc-0.3.49-Windows-x64.zip`（`146,672,771` B），`app.asar` `18,638,435` B，`win-unpacked`（不含 `data`）`23` 个文件 `342,725,841` B，`locales` `2` 个，原有 `data` `76` 个文件保留；已激活 `dist\win-unpacked\MdDoc.exe` 通过隔离 `npm run test:integration`（`17/17`，HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,508` B）；说明：隐藏窗口 CDP 回归不替代真实系统 IME 候选交互验收，`dist/` 仅留本机不入库。

## 0.3.48 验证汇总（2026-12-19，记录日期 UTC+08:00）

- **源码门禁（提交 `2596051`）**：独立 `code-reviewer` 评审意见全部落地后，`npm run verify` 5/5 全通过（`build` `549` 条许可证条目、单元 `599/599`、`test:integration` `17/17`、性能预算 `12/12`）；`MDDOC_TEST_HIDDEN=1` 通过 `line-status`、`document-search`、`search-dense`、`replace-capacity`、`chrome-layout`、`tabs-undo`、`external-refresh` 与 `exit-processes` 专项回归（评审修复后复跑 `line-status`、`document-search`、`chrome-layout`、`exit-processes` 全部通过）。升版 `0.3.48` 后 `npm run test:release` 与 `changelog.test.js` + `release-consistency.test.js`（`11/11`）通过。
- **便携包预览与 `dist/` 激活**：候选 `pack-e49fe699-9931-41bf-be6a-bf5ab8d52472` 与已激活 `dist\win-unpacked\MdDoc.exe` 均通过隔离 `exit-processes.electron.js`（`2/2`，`remaining: []`）与 `npm run test:integration`（`17/17`，HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,508` B）；`dist\MdDoc-0.3.48-Windows-x64.zip` 为 `146,671,328` B，`app.asar` `18,633,254` B，`win-unpacked`（不含 `data`）`23` 个文件 `342,719,504` B，`locales` `2` 个，`data` `76` 个文件保留；说明：隐藏窗口 CDP 机制回归不替代真实系统 IME 候选交互验收，性能优化尚未做真实大文档前后计时对比，`dist/` 仅留本机不入库。

## 0.3.47 验证汇总（2026-12-16，记录日期 UTC+08:00）

- **源码门禁**：独立 `code-reviewer` 评审意见全部落地后，`npm run verify` 5/5 全通过（`test:release` `0.3.47`、`build` `549` 条许可证条目、单元测试 `597/597`、`test:integration` `17/17`、确定性性能预算 `12/12`）。
- **Electron 专项回归（`MDDOC_TEST_HIDDEN=1` 顺序运行）**：`test:composition`、`test:external-refresh`、`test:tabs-undo`、`test:callout`、`test:callout-images`、`test:layout`、`node test/open-preferences-failure.electron.js`、`node test/save-preferences-failure.electron.js`、`node test/exit-processes.electron.js` 全部通过（0 失败）。
- **便携包预览与 `dist/` 激活**：候选 `pack-b7f88e25-156d-40e6-b3d1-2a42a9510852` 与已激活 `dist\win-unpacked\MdDoc.exe` 均通过隔离 `exit-processes.electron.js`（`2/2`，`remaining: []`）与 `npm run test:integration`（`17/17`，HTML `512,674` B / PDF `106,214` B / PNG `40,125` B / DOCX `9,508` B）；`dist\MdDoc-0.3.47-Windows-x64.zip` 为 `146,667,974` B，`win-unpacked`（不含 `data`）`23` 个文件 `342,705,079` B，`locales` `2` 个，`data` `76` 个文件保留；说明：隐藏窗口 CDP 机制回归不替代真实系统 IME 候选交互验收，`dist/` 构建产物仅留本机不入库。

## 0.3.40–0.3.43 验证汇总（2026-12-13，记录日期 UTC+08:00）

- **0.3.43**：独立 `code-reviewer` 复核并修复 4 项后，`npm run test:release` 通过，`npm run verify`（单元 `572/572`、集成 `17/17`、性能预算 `12/12`）、`long-paragraph-export-check.js --colon-only`、`test:help`、`test:layout`、`exit-processes.electron.js`（`2/2`）、`close-partial-save`、`close-recovery-failure` 全通过；候选 `pack-5599228d-cddd-4ec3-b433-64957e0399c2` 与正式 `dist\win-unpacked\MdDoc.exe` 均通过隔离 `exit-processes`（`2/2`）与 `test:integration`（`17/17`）；`locales` 2 个、`data` 76 文件保留；完整 PDF 长段导出依赖本机 PyMuPDF 未复跑。
- **0.3.42**：独立 `code-reviewer` 复核后，`npm run verify`（`572/572`、`17/17`、`12/12`）、`test:help`、`test:layout`、`preferences-refresh`、`exit-processes`（`2/2`）及候选/正式 `dist` 隔离回归全通过。
- **0.3.41**：`npm run verify`（`565/565`、`17/17`、`12/12`）、`exit-processes`（`2/2`）、`close-partial-save`、`close-recovery-failure` 及候选/正式 `dist` 隔离回归全通过；确认 `PID 44556` 为 Windows 0 线程 0 句柄已终止僵尸壳而非活子进程泄漏。
- **0.3.40**：`npm run test:release`、`build`（`vendor` 535→75 文件）、`test:integration`（`17/17`）、`test:performance-budget`（`12/12`）、`test:help` 及候选包隔离集成与性能预算通过；详细字节数与每版交付记录见 [HANDOFF.md](HANDOFF.md)。

## 2026-12-06 工程化改造（源码 0.3.39，记录日期）

- 文档：README 首行、当前安装包名、CHANGELOG 版本标题与 package.json 对齐；VALIDATION 标题改为不绑定版本的通用标题。
- 新增 `npm run test:release` 发布文档一致性检查；新增 `test/release-consistency.test.js`，覆盖真实仓库和合成 fixture 的通过、标题过期、ZIP 名过期、CHANGELOG 缺失及无效版本。
- 新增 `npm run verify`：清理测试环境变量后依次执行发布检查、build、单元测试、集成测试和确定性性能预算；新增 `test:ci` 使用 4 并发、90 秒超时。
- 本机结果（2026-12-06）：`npm run test:release` 通过；`npm test` 最终 549/549。较早全量/verify 曾出现 `text-document`、`external-monitor-review` 与 `pack-preservation` PowerShell 文件锁测试超时，单文件复核通过；安装版运行时的 `build-lock` 失败符合安全守卫，关闭后最终 `npm run verify` 通过（单元 549/549、集成 17/17、性能预算 12/12）。失败记录保留。
- 语言资源裁剪：package.json 增加 `electronLanguages: ["zh-CN","en-US"]`；`scripts/pack-stage-manifest.js` 新增与 electron-builder 26.18.0 一致的 locale 过滤，`test/pack-stage-manifest.test.js` 覆盖匹配、全部不匹配保留全部、额外/缺失 locale 拒绝；`test/package-footprint.test.js` 改为断言配置和保留资源。
- 激活保护：`pack-preservation.capturePreservation` 新增可选 `ignore`；`scripts/pack.js` 在候选存在 locale 时忽略旧 `locales/*.pak`，避免把已裁剪的运行时载荷当作用户额外文件恢复。`test/pack-preservation.test.js` 和 `test/pack-stage-workflow.test.js` 覆盖旧 locale 不恢复、普通用户文件仍保留；`scripts/pack-stage-workflow.test.js` 同时覆盖 `MDDOC_ELECTRON_DIST` 离线构建参数。
- 实包：最终候选 `pack-f9a5790b-2be5-4662-9451-03fe5a91c590` 通过结构校验和集成 17/17；`locales` 55 个/51,195,078 字节→2 个/1,192,268 字节，ZIP 160,155,878→148,564,968 字节，`win-unpacked` 表观 411,742,103→350,586,977 字节。
- 激活：首次激活 `pack-cc499e39-216f-4561-9406-8321b7aa585c` 后发现旧 53 个 locale 被复制回 `dist`；修复后重新构建并激活 `pack-f9a...`，最终 `dist` 的 `locales` 为 2 个、`data` 79 个文件保留，旧构建送回收站；已安装 EXE 集成 17/17。electron-builder 网络下载超时后使用清理过的本地 Electron dist 完成构建，失败记录保留。
- 未执行：便携启动人工验收、真实系统 IME/剪贴板/物理快捷键、两机替换；`dist` 已替换为 0.3.39。

## 0.3.37 源码标签基准复用（2026-11-19，Home 记录日期）

正式升版源码已重新 build，串行全套 540/540、隔离集成 17/17 通过。首次全套 539/540 的原有临时保存 EPERM 经单项 29/29 和新临时目录全套复核；首次集成建立窗口超时且清理停滞，经核对仅结束自建测试实例后，原命令诊断重跑通过并正常退出。失败记录保留，不改测试断言/超时或文件安全逻辑，不处理用户编辑器。

发布源来自 0.3.36 的隔离、独立评审候选：新增有界脱离页面基准复用，不修改编辑锁或安全/文件写入逻辑。构建、全量单元 540/540（串行）、新增源码/实际候选包 15/15、行标记29、多标签撤销25、外部刷新25、组合输入机制23、集成17和性能预算12通过；异步搜索 controller harness 通过（仅源码 harness），撤销回归的恢复注入仍使用既有源码 harness。未把机制检查称为真实系统 IME/剪贴板验收。

新增实际包组合：两个不同标记文档，重复返回脏源码标签后立即渲染，调用绑定 CmdOrCtrl+F 的真实原生 Find 菜单项；黄色命中范围只属于活动文档，非活动文档专属词无结果，Escape 清除高亮且保持脏稿、另一标签和两磁盘文件正确，截图已目检。隐藏窗口的 CDP/Electron 合成按键不能触发原生菜单，失败记录保留；成功菜单路径不等于物理 Ctrl+F 送达。

覆盖保存原文、BOM/CRLF、dirty、行差异、跨模式 undo/redo、另存、外部更新、Lute 配置失效、快速切换防串写、标签关闭释放及容量边界。产品源码字节与候选 ASAR 核对一致；真实 FRS 的 12 次对照完成并正常退出，原输入和原安装数据哈希未变。匿名化结果和资源限制见 PERFORMANCE.md。

保留已知限制：并发单元轮次有临时文件改名 EPERM，最终串行 540/540；未改断言或写入安全逻辑。旧 search-history-check 的隐藏源码选区假设在原版 0.3.36 和候选同样失败，未修复或标为通过。原始失败日志、截图与私人文档仅留本机、不入 Git。

正式 0.3.37 必须从推送核验的准确源提交重新暂存，至少执行 test:saved-baseline、test:source-return-search、test:tabs-undo 及实包集成，再按 pack 的 --activate 安全流程替换；保留数据和内置回滚/运行进程守卫，不额外手工备份、不强关用户编辑器。两机真实替换结果需分别报告，不因源码推送完成而宣称安装完成。
