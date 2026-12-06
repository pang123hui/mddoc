# MdDoc 0.1.1 验证记录

## 0.3.37 源码标签基准复用（2026-11-19，Home 记录日期）

正式升版源码已重新 build，串行全套 540/540、隔离集成 17/17 通过。首次全套 539/540 的原有临时保存 EPERM 经单项 29/29 和新临时目录全套复核；首次集成建立窗口超时且清理停滞，经核对仅结束自建测试实例后，原命令诊断重跑通过并正常退出。失败记录保留，不改测试断言/超时或文件安全逻辑，不处理用户编辑器。

发布源来自 0.3.36 的隔离、独立评审候选：新增有界脱离页面基准复用，不修改编辑锁或安全/文件写入逻辑。构建、全量单元 540/540（串行）、新增源码/实际候选包 15/15、行标记29、多标签撤销25、外部刷新25、组合输入机制23、集成17和性能预算12通过；异步搜索 controller harness 通过（仅源码 harness），撤销回归的恢复注入仍使用既有源码 harness。未把机制检查称为真实系统 IME/剪贴板验收。

新增实际包组合：两个不同标记文档，重复返回脏源码标签后立即渲染，调用绑定 CmdOrCtrl+F 的真实原生 Find 菜单项；黄色命中范围只属于活动文档，非活动文档专属词无结果，Escape 清除高亮且保持脏稿、另一标签和两磁盘文件正确，截图已目检。隐藏窗口的 CDP/Electron 合成按键不能触发原生菜单，失败记录保留；成功菜单路径不等于物理 Ctrl+F 送达。

覆盖保存原文、BOM/CRLF、dirty、行差异、跨模式 undo/redo、另存、外部更新、Lute 配置失效、快速切换防串写、标签关闭释放及容量边界。产品源码字节与候选 ASAR 核对一致；真实 FRS 的 12 次对照完成并正常退出，原输入和原安装数据哈希未变。匿名化结果和资源限制见 PERFORMANCE.md。

保留已知限制：并发单元轮次有临时文件改名 EPERM，最终串行 540/540；未改断言或写入安全逻辑。旧 search-history-check 的隐藏源码选区假设在原版 0.3.36 和候选同样失败，未修复或标为通过。原始失败日志、截图与私人文档仅留本机、不入 Git。

正式 0.3.37 必须从推送核验的准确源提交重新暂存，至少执行 test:saved-baseline、test:source-return-search、test:tabs-undo 及实包集成，再按 pack 的 --activate 安全流程替换；保留数据和内置回滚/运行进程守卫，不额外手工备份、不强关用户编辑器。两机真实替换结果需分别报告，不因源码推送完成而宣称安装完成。

验证日期：2026-11-07。Windows x64（10.0.26300）。

最新逐行标记的验证见末节；此前章节保留为历史记录。

## 交付

- 根目录入口：启动 MdDoc.cmd
- 程序：dist\win-unpacked\MdDoc.exe
- 免安装包：dist\MdDoc-0.1.1-Windows-x64.zip
- ZIP 大小：160488429 字节，约 153.05 MiB。
- SHA-256：2DB28E278484DB6A0DE6E7F6A2B627F24A8009BEAE261C3F8EECF432278D4356
- dist 只保留最新 0.1.1，不保留版本子目录。旧构建已送入回收站；旧 data 的 77 个文件完整保留到新版，逐文件哈希与替换时回收的原目录一致。

## 布局改进

相同 2007px 窗口的实测结果：

- 正文可用宽度：626.4px → 1657.7px。
- 正文字号：16px → 18px；代码和表格同步增大。
- 默认宽幅使用可用窗口，左右内边距由约 137px 减到约 40px。
- A− / A＋ 调整 14–26px 字号；点击字号数字恢复 18px。
- 「宽幅 / 舒适」提供全宽与 1100px 阅读宽度，字号与宽度偏好会持久保存。
- 1320px 窗口正文约 998px；900px 窗口正文约 641px，无页面横向溢出。

## 已通过的验证

1. npm test：15 个单元测试，包括 3 个打包与数据保留检查。
2. npm run pack：先在临时目录构建，完成后替换 dist 中的程序和 ZIP；旧构建进入回收站。
3. 对最终成品 EXE 执行集成回归：15 个检查点通过，包含离线渲染、三个 Mermaid 图表、公式、源文件往返、BOM/CRLF 保存、备份、图片、四种导出、安全拦截、草稿恢复和立即关闭保存。
4. 对最终成品 EXE 执行布局回归：2007/1320/900px、字号控件、宽度切换、源码模式、未修改状态、重启后偏好保留均通过。
5. 最终 app.asar 中七个核心应用文件与当前源码逐字节一致。
6. 浅色宽幅界面已实际查看；0.1.0 已验证的深色样式和导出能力在本次集成回归再次验证。

成品功能回归：test-output\integration-1794060537256\report.json
成品布局回归：test-output\layout-1794057354397\report.json
改进截图：对应布局回归目录中的 after-2007.png、after-1320.png。

## 范围与限制

- 测试数据均为本地生成样例，不含用户的工程文档；test-output、运行数据和构建产物不加入 Git。
- 程序未代码签名；未覆盖所有 Windows 版本、缩放比例、输入法或任意 Markdown 扩展。
- Word 中 Mermaid 与公式保留源文本；未提供图床上传。其他限制见 README.md。
- 生产依赖最近一次 npm audit --omit=dev 为 0；完整 audit 的构建工具 minimatch 间接依赖仍有 6 项 moderate 告警。这些构建依赖不随运行程序打包；未自动执行涉及破坏性降级的修复。
## 本次目录整理验证

- `dist` 顶层仅有 `win-unpacked`、`MdDoc-0.1.1-Windows-x64.zip`、`builder-debug.yml`，没有版本子目录或旧版 ZIP。
- `启动 MdDoc.cmd` 和便携测试默认路径均指向 `dist\win-unpacked\MdDoc.exe`。
- 最新 EXE 使用隔离测试数据启动成功；应用版本为 0.1.1，正在运行时再次打包会停止，不覆盖正在使用的程序。
- ZIP 共 77 个条目，不含用户 `data`；其中 EXE、app.asar 与最终便携目录逐字节一致。
- 打包前较早快照与替换时快照之间有 14 个 Chromium 缓存/会话日志变化；新目录的全部 77 个 data 文件与回收站中替换时的原目录哈希一致，原始副本仍可恢复。未覆盖偏好或草稿。
- `npm run build`、`npm test`、`npm run pack`、最终 EXE 的 `npm run test:integration`、运行中替换保护检查和 `git diff --check` 均通过。
- 上述目录整理阶段只调整构建目录和数据保留流程，当时未改动应用界面；后续表格与工具提示修复的验证见下节。
- 验证文件：`test-output\flat-dist-data-verification.json`、`test-output\flat-dist-launch-result.json`。

## 表格与工具提示修复（2026-11-07）

- 表格使用可用正文宽度，首列占 22%，长中文、连续英文/代码和后续说明均在单元格内换行，防止长值挤压首列或隐藏右侧列。
- 编辑器与 HTML/PDF/PNG 共享表格样式，不修改用户 Markdown。窄窗口内容完整保留，必要时增加行高。
- 工具栏提示使用 Vditor 支持的向下定位，首个按钮向右展开，避免被编辑器上边界或左边界裁切。保留编辑器原有 overflow 与安全设置。
- 旧布局回归的“一定比已安装版本宽 1.8 倍”改为不能比已安装版本变窄，保留正文宽度、字号、模式切换与持久化断言，使重复验证同版构建有效。

最终便携 EXE 的验证：

1. `npm test`：15 个单元测试通过。
2. `npm run test:integration`：全部 15 个检查点通过，含四种导出、保存、BOM/CRLF、备份、草稿、安全隔离与最后输入保存。
3. `npm run test:tables`：1967/1320/900px、四列及七列、长代码/中文、26px 字号、舒适模式、深色、源码往返与未修改保存均通过；HTML 在 1040/720/390px 下无单元格裁切和页面横向溢出。
4. `npm run test:toolbar`：五个可用按钮在 1967/900px 下的提示完整落在编辑区域内；重复悬停、Escape、源码往返、深色及键盘焦点通过。
5. `npm run test:layout`：2007/1320/900px、字号控制、正文宽度、未修改状态与重启后偏好通过。
6. 已实际查看表格宽屏/窄屏、工具提示、导出 PNG 与 PDF。表格 PDF 共两页，首列标识符与最后一列完整文字可提取；Word 中编辑表格、中文及保留的 Mermaid 源文本已检查。
7. `npm run pack` 成功。最终 ASAR 的九个应用文件逐字节匹配源码，运行时包信息与随包 README 一致。ZIP 77 项，EXE/ASAR/README 与便携目录一致，不包含用户 data。
8. 独立代码复核未发现阻断问题，`git diff --check` 通过。此前目录整理及数据保留流程一并保留。

报告：
- `test-output/table-layout-1794062088191/report.json`
- `test-output/toolbar-layout-1794062218537/report.json`
- `test-output/layout-1794062113502/report.json`
- `test-output/integration-1794062092611/report.json`
- `test-output/table-toolbar-release-integrity.json`

原有便携数据保留、运行中拒绝覆盖与旧版回收站流程不变。未升级依赖、变更签名或改动其他项目。

## 逐行改动标记（2026-11-07）

- 左侧新增低饱和绿标、红色修改标和删除短横。基准为最近打开/成功保存的内容；撤销回原文和成功保存恢复绿色。取消或保存失败不清除标记。
- 源码按实际文本行比较；即时渲染定位显示行，表格按行、图片/图形按块处理。复杂格式与文字同时改变时保守标红整段，恢复草稿无可靠基准时显示灰色。
- 纯源码语法差异可提示“源码有改动”。超 40 万字符或 6000 行/内容块会明确限制标记，避免误报干净。标记留在编辑 DOM 外，不写入 Markdown 或导出文件。
- 保留所有沙箱、上下文隔离、CSP 和离线限制。没有新增依赖、网络请求、提交或推送。

最终验证：
1. npm run build 成功；npm test 20 个测试通过，包含随机差异比对和长文本防溢出。
2. 源码与最终便携 EXE 的 npm run test:line-status 均通过 26 个检查点，覆盖真实键盘撤销、删除、表格、折行、真实滚动、字号、窄窗口、保存成功/取消/失败、外部修改冲突、取消关闭、恢复草稿、零宽字符、编号、任务勾选、格式混合更改、大小限制和空文档。
3. 源码与最终 EXE 的 npm run test:integration 均通过全部 15 个检查点，包含立即关闭保存最后输入、BOM/CRLF、备份、草稿、安全隔离及四种导出。
4. npm run test:layout、npm run test:tables、npm run test:toolbar 均通过，既有宽度、表格和提示框未回归。
5. 已实际查看最终 EXE 的表格红标、段落显示行、滚动对齐截图，以及本次集成导出的 PDF/PNG；HTML、PDF、Word 中未发现标记内容。Word 中表格和中文仍存在。
6. npm run pack 成功；最终 ASAR 的 11 个应用文件与源码逐字节一致。ZIP 77 项，EXE/ASAR/README 与便携目录一致，不含用户 data。
7. 替换前后原有便携 data 的 77 个文件哈希全部一致。旧构建送入回收站，未替换运行中的程序。
8. 独立只读审查指出的源码字符、编号、格式、缓存和大块性能边界已修正；git diff --check 通过。构建仍未签名。

报告：
- test-output/line-status-1794064222031/report.json（最终 EXE，26 项）
- test-output/integration-1794064283488/report.json（最终 EXE，15 项）
- test-output/line-status-1794064041954/report.json（源码）
- test-output/layout-1794064011804/report.json
- test-output/table-layout-1794064061375/report.json
- test-output/toolbar-layout-1794064074453/report.json
- test-output/line-status-release-integrity.json

用户可通过根目录“启动 MdDoc.cmd”或 dist/win-unpacked/MdDoc.exe 运行新版。以上验证完成时，更改尚未提交或推送。

## 连续绿色长条调整（2026-11-07）

根据反馈，将分散的绿色短标改成贯穿正文视口的单条绿色基底，修改位置覆盖红色段，删除位置保留红色短横。未知基准或比较受限时基底为灰色。源码、即时渲染、缩放和滚动仍共用同一套比较与坐标逻辑；没有改动保存和文档内容。

- 源码与最终便携 EXE 的逐行专项均通过 26 个检查点，新增断言确认只有一根完整等高基底、没有独立绿点，并验证源码、滚动和灰色未知状态。
- npm run build、npm test（20 项）、npm run test:integration（15 项）、npm run test:layout 和 npm run pack 通过。
- 实际查看了最终 EXE 的连续条、红色行段及滚动截图，也检查当前 PDF/PNG 导出与 HTML/Word 内容，标记不进入导出。
- 最终 ASAR 的 11 个应用文件与源码一致；ZIP 77 项，不含用户 data。原便携 data 的 77 个文件哈希未变化。旧构建按现有流程回收，未覆盖运行中的程序。
- 独立只读审查无新增阻断；git diff --check 通过。该验证阶段未提交或推送。

报告：
- test-output/line-status-1794065369046/report.json（最终 EXE）
- test-output/line-status-1794065126749/report.json（源码）
- test-output/integration-1794065192329/report.json
- test-output/layout-1794065250212/report.json
- test-output/continuous-rail-release-integrity.json

## 0.2.0 第一批编辑体验、菜单帮助及资源优化（2026-11-08）

### 完成范围

- 保存/另存为更新基准，不重建编辑器；保留撤销/重做、光标、滚动和当前模式；刷新最后输入，取消/失败/外部冲突不清除现场。
- 大纲跟随当前源码或实时渲染结构，重名标题按位置跳转，支持格式化/Setext 标题并排除围栏代码。
- 当前 Markdown 文档查找替换，支持大小写、全字、上下循环、单次/全部替换与一步撤销；精确定位切换到源码模式。跨模式完整历史仍不保证。
- 命令面板与常显文件/编辑/视图/帮助菜单。Ctrl+P 保持 PDF 导出，Ctrl+H 保持标题命令，替换使用 Ctrl+Alt+F。
- 帮助离线显示升级记录、关于 0.2.0 和 542 项真实许可/通知，包含全部 500 个 Chromium 许可文本块。只读 IPC 白名单校验，显示纯文本，不执行上游 HTML。
- 长文默认源码优先、直接源码大纲、字数统计去重/延后；保存基准复用已验证的当前渲染树，只保留语义字段，不持有重复隐藏 DOM；移除固定等待，帮助关闭后释放内容引用。
- 低资源、轻量、打开快已写入 AGENTS.md 的长期开发约束。具体方法、受控前后数据、体积和未解决问题见 PERFORMANCE.md。

### 实际通过的检查

- npm run build；npm test：31 个单元测试。
- npm run test:first-batch：源码与最终便携 EXE 均 16 项。包含保存→撤销→重做、原生源码撤销、重名大纲、替换一步撤销、查找焦点、快捷键、取消保存、外部冲突与首次长文渲染撤销安全。
- npm run test:integration：源码及最终便携 EXE 均 15 项，覆盖离线渲染、BOM/CRLF、备份、图片、安全隔离、四种导出、恢复草稿和立即关闭的最后输入。
- npm run test:line-status：源码及最终便携 EXE 均 26 项，覆盖源码/富文本、段落/表格、真实撤销、字号宽度、滚动、取消/失败保存、恢复、超限和导出隔离。
- npm run test:layout、test:tables、test:toolbar、test:smoke；2007/1320/900 窗口的命令面板与查找面板布局检查。
- npm run test:palette、test:search、test:help：键盘、重复打开、取消、焦点/选区、异步竞态、错误反馈、无匹配、纯文本安全；最终 EXE 的原生 Help 菜单实际点击及许可内容也通过。
- npm run pack；git diff --check。
- 查看代表性界面、PNG 及 PDF 栅格，检查 HTML 内容与 Word XML 的中文、表格、图片和图表源码。未做 Word 客户端全页排版复核；Word 公式/图表仍保留源码，不声称原生转换。

测试中发现并修复了：异步查找抢走输入焦点、首次懒渲染撤销回空文档、Vditor 尚未初始化时绑定滚动事件、未提交的撤销延迟在保存后干扰重做，以及帮助关闭的选区恢复。独立审查参与发现上述问题。最终真实应用回归无未捕获 renderer error，初始化失败提示检查通过。Vditor 原有内联事件的 CSP 拒绝日志仍可出现在冒烟控制台，未放宽 CSP。

隐藏打包窗口的 Playwright 截图路径曾超时，帮助测试改用 Electron 的隐藏 capturePage；这是测试捕获方式调整，不删除功能断言。打包元数据由 electron-builder 去除开发脚本，按运行必需字段核验，不与源 package.json 逐字节比较。

### 便携交付完整性

- dist/win-unpacked/MdDoc.exe 与 dist/MdDoc-0.2.0-Windows-x64.zip 已更新；旧构建按既有流程回收，检测运行中的 EXE 时不会覆盖。
- 23 个应用/生成资源文件与源码逐字节一致，包名/版本/入口/依赖/许可元数据一致；README、LICENSE、THIRD-PARTY-NOTICES、CHANGELOG 与源码一致。
- 原有便携 data 的 77 个文件哈希全部保持不变。
- ZIP 共 78 项，不含用户 data；153.8MiB。完整便携目录不含用户 data 约 392.2MiB。
- 最终 app.asar SHA256：f48ee4630fb59c954a5813b0be7e82ccefca06a358607436e0ee2843ee866d77。
- ZIP SHA256：9f80413f1e040670f44bc1d62db45533c747d5331d01090e082bb4999356c5cb。

### 性能结论与边界

受控的 100KiB 同场景便携版启动 2187→1771ms，私有提交内存 426.0→407.4MiB；小文档和 1MiB 源码内存变化很小。Electron 基础占用仍高，不能宣称已经极低占用。帮助关闭后未观察到立即归还系统内存。

最终源码大纲中位数 100KiB/400KiB/1MiB/2MiB 为 2.8/11.9/20.0/41.2ms，旧版前三档为 256/1180/6053ms 且大纲过时。最终 100KiB 首次查找有 787.6ms 慢样本，不隐去。大文档完整即时渲染的 1MiB 查找、2MiB 渲染此前超过 30 秒，本轮未再次宣称通过。详细方法及全部局限见 PERFORMANCE.md；本地回归不等于远端 CI 通过。

报告路径（本机 test-output，未提交私人数据或原始运行目录）：
- first-batch-1794100379357/report.json（最终 EXE，16 项）
- integration-1794100503518/report.json（最终 EXE，15 项）
- line-status-1794100558293/report.json（最终 EXE，26 项）
- first-batch-release-integrity.json
- resources-1794099960498/report.json、resources-1794100210103/report.json
- performance-resource-optimized-final-1794100271883/report.json

## 2026-11-08 第二批：0.3.0

### 完成内容

- 单编辑器多标签：独立未保存文本、光标/滚动、撤销历史和文件/图片能力；快速切换保留 Ctrl+K 链接。上限 20 标签、当前文本总计 48MiB，每标签历史 200 步/2MiB（最新一项超限操作仍可撤销），不保留每标签渲染 DOM。
- 源码/即时渲染共享增量历史；仅模式切换不制造规范化编辑，不改原始磁盘文本；保存更新基准不清历史。文档切换锁住编辑面与工具栏，末次输入必须先同步。Save As 拒绝其他已开文件的真实路径别名。
- 多草稿恢复：错误/超限/截断恢复文件整体拒绝并提示，保留原文件，不静默丢掉部分草稿。会话历史不写磁盘；恢复为安全未命名文档，相对图片仍需按原路径重新打开。
- 按内容加权的响应式表格列宽，采样有上限，表头/正文共同参与；超长值和窄窗口可读，编辑与 HTML/PDF/PNG/Word 使用相同比例规则；65 列 Word 回退仍保留全部单元格。
- 离线升级记录新版式、浅深主题与固定底栏，署名 MdDoc contributors；真实历史内容和上游许可保留。升级记录独立小文件，不解析整个许可数据。
- 逐行标记缓存与源码历史输入优化，结构性能门槛；进一步发现并修复 Lute 平方级重复清理，通过固定哈希构建适配，不改上游源码/许可、不放宽沙箱或 CSP。

### 最终源码验证

- build 成功，57/57 单测通过（其中 4 项新增 Lute 等价/线性回归）。
- 25/25 标签和共享撤销：`tabs-undo-1794105032875`。
- 15/15 集成，包含四种导出、BOM/CRLF、备份/恢复/最后输入和隔离边界：`integration-1794105044737`。
- 26/26 逐行标记：`line-status-1794105097952`。
- 11/11 确定性性能门槛：`performance-budget-1794105158085`；另有 Lute 60→120 个兄弟块的线性遍历计数门槛。
- 密集 1MiB 三次全部跑通，不再超 30 秒；规范化全文与上游逐字节相同。完整数据、原始失败和公开竞品证据详见 PERFORMANCE.md。
- 查看最终源码集成导出 PNG，中文、表格、图片、三种 Mermaid、公式及代码高亮可见，无编辑标记泄露。之前亦查看表格导出 PDF/窄屏 HTML 及帮助截图。

### 未完成的性能目标与验证边界

密集 1MiB 富文本仍约 7–8 秒首次全量切换、约 5 秒首次编辑刷新、合计工作集约 2.6GiB，不能称为已满足低资源/轻快目标。未安装 Zed 或 Typora；公开资料没有同机同样本、同能力的完整性能证据，不能宣称“至少不低于竞品”。源码优先避免默认触发该压力场景，不是删除富文本能力。2MiB 全量富文本本轮未重跑。

尚未覆盖真实原生 IME 的完整组合输入、操作系统断电/硬件故障、Word 客户端全页排版、真正冷磁盘启动或远端 CI。仓库没有 .github 工作流；本地通过不等于远端 CI 通过。允许保留的 Vditor 内联事件 CSP 拒绝日志没有通过放宽策略消除。最终便携包以以下后续记录为准，早先 0.3.0 中间包不能替代修复后的验证。

### 最终便携包与用户数据保护

重新打包成功：`dist/win-unpacked/MdDoc.exe`、`dist/MdDoc-0.3.0-Windows-x64.zip`。27 个自有/生成文件（含修补后的 Lute）、运行必需元数据与四份说明文件逐字节核对通过；ZIP 78 项、不含 data、161,238,215 字节，比 0.2.0 的 161,225,082 字节增加 13,133 字节（约 12.8KiB）。

首次用 01:38Z 的旧 data 快照验证失败，原因是便携 profile 在 02:15–02:16Z 期间已更新偏好与缓存。没有把旧偏好恢复覆盖回去。随后从本次 02:34:31Z 回收的直接上一份便携目录重建真实打包前证据，与新包内 77 个 data 文件逐字节核对全部一致。旧构建按既有可恢复回收流程处理，没有永久删除用户文件。该验证比简单忽略失败或重新把当前目录当作“之前”更严格。

完整性报告：`test-output/second-batch-release-integrity.json`；最新打包前证据：`test-output/second-batch-final-release-before.json`（标明从直接上一份构建重建）。

- app.asar SHA256：`0015d05246091edd11d42d88efcc674a14578e908991d346ab59a1e7296c0322`。
- ZIP SHA256：`2388ec08af81a2b020840e01475e2c7e381e484e517507ba9d9cdc5e91a58ac8`。

所有最终 EXE 测试继续使用隔离 MDDOC_TEST_DATA，不操作便携 data 中的用户文档。打包版未签名，测试不等于 SmartScreen 信誉或第三方安全认证。

### 修复后最终 EXE 功能回归

使用 `MDDOC_EXECUTABLE=dist/win-unpacked/MdDoc.exe` 的实际 0.3.0 包，全部通过：

- 标签/统一撤销 25 项：23 项实际 EXE，另 2 项启动恢复/关闭干净标签明确使用源码 harness 注入确定性启动对话框；没有把后两项宣称为 EXE 覆盖。`tabs-undo-1794105375265`。
- 查找/历史 4 项：`search-history-1794105387166`。
- 第一批功能回归 16 项：`first-batch-1794105391616`。
- 完整集成 15 项：`integration-1794105406615`。
- 逐行标记 26 项：`line-status-1794105457262`。
- 响应式表格：1967/1320/900 编辑区、不同表头/数据、极长值、7 列、26px、暗色、源码/保存以及导出 1040/720/390，`table-layout-1794105516359`。
- 升级记录布局：1320/900/520、暗色、滚动固定栏、对比度和关闭释放内容，`help-layout-1794105529311`；另实际原生 Help 菜单、542 个许可条目、窄 IPC、纯文本和焦点恢复专项通过。
- 11 项性能门槛实际 EXE 通过：`performance-budget-1794105548206`。

实际查看了这次最终 EXE 的宽表格和深色升级记录截图：类型列明显窄于值定义/描述列，长值换行可访问；版本条、正文和关闭按钮可读，底栏显示 Copyright © MdDoc contributors。最终 EXE 集成四类导出与源码结果一致，测试未捕获 renderer error。

最终 EXE 的 9 次普通资源测量全部完成：resources-1794105556089/report.json；另 1 次密集 1MiB 全链路（完整渲染→编辑→flush→回源码）通过：rich-performance-portable-linear-lute-1794105598056/report.json。这仅说明没有超时/内容丢失，不代表约 7.45 秒/2.61GiB 的体验已达目标。

## 2026-11-08 自身性能优化：0.3.1

按用户新方向暂停竞品比较，做自身同样本优化。修复高亮库/语言包重复并发执行，增加单项有总量限额的精确序列化缓存，导出成功/异常均释放临时DOM；没有新增依赖、网络、遥测，未放宽CSP、沙箱或文件能力边界。

独立审查发现并修复两个实质风险：不同资源共用ID不能合并、表格输出扩张必须纳入缓存容量。独立真实Lute/配置与导出异常测试22项全部通过（含主测试文件）；最终全量单测79/79通过。

源码验证全部通过：
- npm run build 与 npm test（79项）。
- test:integration：15项，四类导出均验证stage清空，BOM/CRLF原样保存、备份、恢复、末次输入、冲突取消及安全边界。integration-1794107870538。
- test:tabs-undo：25项，tabs-undo-1794107939446。
- test:search-history：4项，search-history-1794107948114。
- test:performance-budget：12项，新增完全相同HTML仅命中有界缓存；performance-budget-1794107952363。
- test:line-status：26项，line-status-1794107959626。
- test:tables：响应式宽窄/长内容/导出，table-layout-1794108018525。
- test:help-layout：四个真实版本分组、宽窄/暗色/固定底栏/关闭清理，help-layout-1794108029422。

查看了本轮PNG导出：中文、公式、三种Mermaid、表格、代码高亮、本地图片和任务勾选均完整，未泄露编辑标记。最终EXE导出PNG与该已查视图逐字节一致，SHA256为4472e1b9343c9d7c24b9aa871c21af3e90baacf00ede46d58c5eb249d873b62a。

最终便携包实际验证：
- integration-1794108182746：15项，四类导出与上述内容一致，stage全部清空。
- tabs-undo-1794108234091：25项中的23项实际EXE；另外2项明确使用源码harness注入启动恢复对话框，不冒充EXE覆盖。
- performance-budget-1794108247169：12项实际EXE通过。
- resources-1794108254323：9个普通启动/资源样本全部完成。
- rich-performance-self-improve-portable-1794108297567：密集1MiB渲染→编辑→flush→源码全部完成，1477/1477高亮完整，无renderer error。

同条件三样本A/B：1MiB首次完整编辑4812.5→2670.3ms，私有提交2525.9→2096.6MiB；首次富文本建树6926.7→7100.3ms，没有改善；输入返回169.0→175.4ms，也未改善。当前仍约20.4万个DOM元素与每次真实编辑的全文转换，不满足最终轻快低占用目标。诊断GC数据与自然运行数据分别保存，未拿GC后更小数值替代自然成绩。全部原值与方法见PERFORMANCE.md及benchmarks/2026-11-08-self-improvement.json。

打包与数据保护：
- dist/win-unpacked/MdDoc.exe；dist/MdDoc-0.3.1-Windows-x64.zip，161239825字节（比0.3.0增加1610字节）。
- 打包前确认无运行中的MdDoc；77个最新data文件哈希预先记录于self-improvement-release-before.json。旧构建送回收站，未从旧快照恢复用户数据。
- 29个自有/生成文件（含缓存模块、修补Vditor和Lute）逐字节核对，77个data文件全部保留；ZIP78项且不含data。全部测试后再次核验通过。版本化报告：test-output/release-integrity-0.3.1.json。
- app.asar SHA256：0a9af6732f81cfc1332bddabd4e680527e91735db78a8dc7b7cb3fb1be771a8b。
- ZIP SHA256：a00f7d217a824d41af5af267ec5c95e76dc7756fc71fc4579f61ee9bc4006a6f。

上述验证完成时尚未执行git commit/push，基线HEAD为8af23aa；后续用户批准的发布状态以git记录为准。没有安装竞品。未重测2MiB全量富文本、真实原生IME长时间组合输入、Word客户端全页排版、断电和真正冷磁盘缓存；未执行远端CI。程序仍未签名。不能将已通过的定点回归等同于性能目标已全部达成。


## 2026-11-08 视口布局与输入安全：0.3.2

0.3.1已按用户要求提交并推送，提交41ebc89935d34783723fcd7717ac2a67c3aa1d06在本轮本地验收期间再次与远端main核对一致。以下初次验收完成时，0.3.2仍属于继续优化的本地候选，尚未提交或推送。随后用户明确要求推送，后续状态见本节末尾及Git记录。

### 已完成源码验证

- npm run build、npm test：101/101单测通过，包含有界视口、零同步快照几何、旧定位取消、LF晚帧定位、固定hash输入适配与事件取消等。
- 完整集成16项：integration-1794119209865；加入实际版本footer断言，四类导出、源码字节、保存/恢复/冲突取消与安全边界通过。
- 标签/统一撤销25项：tabs-undo-1794119263964；查找/历史4项：search-history-1794119274384；结构性能门槛12项：performance-budget-1794119278710。
- 逐行标记26项：line-status-1794119285971；动态表格与宽窄/长内容/源码和导出：table-layout-1794119344899。
- 原生帮助菜单、真实版本、542项离线许可、窄IPC、焦点和模态控制：test:help通过；宽窄/暗色/固定底栏：help-layout-1794119363054；第一批功能16项：first-batch-1794119367905。
- 视口原方案源码51项及视图恢复4项分别通过1794116478072、1794117300408。后续代码安全修补和LF晚帧修补仍须由最终EXE的同一矩阵确认，不能把早期冻结源码冒充最终包。
- 固定1MiB代码末端输入8项通过code-boundary-regression-candidate-dense-1794118786210，small8项通过1794118681735。代码内容、语言、两段输入/Enter、一次undo→redo→undo、Shift原生选择/复制、Unicode合成粘贴、CDP组合、鼠标编辑、copy payload/tooltip与原文件均验证。另空代码、多尾空行、160行、先全选后收起、先释放Ctrl、普通末段等用例通过。
- CV＋超屏代码＋尾空行失败1794118945972促使共享viewport补充LF行框，修后1794119135634的contentSafe/geometryCovered/completed全为true，pageErrors为空。

源码导出PNG与此前已检查的0.3.1图像逐字节一致，SHA256仍为4472e1b9343c9d7c24b9aa871c21af3e90baacf00ede46d58c5eb249d873b62a。没有通过删断言、只看光标外观或修改原文来掩盖输入损失；错误版本和否决实验保留在测试输出中。

### 打包及首次完整性核对

- npm run pack完成，dist/win-unpacked/MdDoc.exe及dist/MdDoc-0.3.2-Windows-x64.zip；ZIP161248267字节，比0.3.1多8442字节，约8.2KiB，没有新增依赖。
- 打包前确认无运行中的MdDoc，重新采集最新77个portable data文件哈希到viewport-release-before.json。先构建完整新包，再复制现有data，旧构建送回收站，没有从旧快照恢复覆盖用户内容。
- release-integrity-0.3.2.json：30个自有/生成源码文件和运行元数据逐字节匹配，77个data文件哈希及数量保持一致；ZIP78项且不含data。实际EXE测试后还会再次核对。
- app.asar SHA256：2f4f90ae05e11d72d14bef31c27f3d3ed4c50b0fe098233a43d23d5205cf04a5。
- ZIP SHA256：d58eb623c8ec554b3ae77d1c4e449da14df9bee41cf8b91bc7689246efe03ccb。

空行采用既存LF的真实Range行框，并与原生鼠标点击对照，不改实际Selection。真实Windows输入法、OS剪贴板、屏幕阅读器、End尚未释放时交错输入、真正冷缓存与长时间运行仍未认证；程序未签名，未执行远端CI。密集文档完整DOM及真实编辑全文序列化仍是结构性限制。


### 最终实际EXE验收及未通过项

总报告：test-output/portable-final-acceptance-1794120945094/report.json。计划功能门禁126项通过，其中124项实际EXE、2项明确为source harness，不代表所有追加诊断都通过：

- 视口51项：viewport-layout-1794119551855；视图恢复4项：viewport-layout-1794120262901。
- 代码末端small8项：code-boundary-regression-candidate-small-1794120314068；固定1MiB8项：code-boundary-regression-candidate-dense-1794120387096；CV超屏代码/尾空行2项：code-boundary-regression-candidate-small-1794120572869。
- 集成16项：integration-1794120601364；多标签/历史25项：tabs-undo-1794120658127，其中23项实际EXE、2项启动恢复/关闭harness；性能门槛12项：performance-budget-1794120676203。
- 资源9次：resources-1794120696690；标准密集性能6次：rich-performance-viewport-final-portable-1794120750161；独立有效导航1次：rich-performance-viewport-final-portable-nav-1794120811438。方法、原值和限制见PERFORMANCE.md。

本次末表PNG实际检查完整。第一张tooltip图未显示提示，没有当作视觉通过；小范围真实hover复核1794120217867记录opacity由0.494458到1、前后几何不变，稳定截图中的黑色“复制”提示实际可见。未修改生产代码来迎合截图，保留首张未通过图与捕获时序证据。最终EXE的PNG导出SHA与已检查源码及0.3.1逐字节相同（4472e1b9…3b62a）。

追加的一键复制按钮click诊断未通过：候选1794120543754、冻结0.3.1对照1794120856363都未触发被拦截的execCommand。未操作系统剪贴板，未放宽CSP；没有console证据足以判定原因。此既有功能缺口尚未修复，不能将复制payload/tooltip测试算作按钮端到端通过。

所有测试结束后再次运行release-integrity-check：30个自有/生成文件、77个data文件哈希和数量仍一致；额外逐字节哈希核对ZIP内MdDoc.exe、resources/app.asar及4份说明/许可文档与已测试便携目录完全一致。ZIP不含data，78项；asar/ZIP哈希和161248267字节体积均未变。上述验收结束时，所有测试实例已关闭，尚未新增提交或推送；当时HEAD与远端main仍是已发布的0.3.1提交41ebc89。


### 用户要求推送后的升级记录规范与复核

用户随后明确要求提交并推送本次0.3.2改动，并补充升级记录规范。根目录CHANGELOG.md的30个变更条目已按真实历史整理为“新增：”“修复：”“优化：”开头的简短句子；保留五个版本/历史分组、未解决问题和适用边界，AGENTS.md同步长期维护规则。新增测试校验分类、顺序、当前版本及离线UI逐条一致。

再次执行npm run build、npm test（103/103通过）、npm run test:help和npm run test:help-layout，全部通过。布局报告为test-output/help-layout-1794122657680/report.json，覆盖1320/900/520、深色、滚动固定栏、对比度和关闭清理；实际查看1320浅色截图，分类、版本横条与Copyright © MdDoc contributors均清晰。新增分类仅影响帮助内容，未改生产编辑逻辑。

推送前发现用户正在使用dist/win-unpacked/MdDoc.exe，运行数据的缓存及偏好正在更新。因此没有关闭用户程序、替换便携包或恢复旧data快照。旧77文件快照与活动data的比较不再是有效的静态发布验收，失败保留，未用它覆盖用户当前数据。先前最终EXE验证仍对应上文固定asar/ZIP；预推送检查再次确认这两份构建哈希未变，30个运行源码/生成文件与该构建一致（此次重新生成分类文本之前）。报告test-output/pre-push-0.3.2-artifacts.json。

此次源码包含最新分类记录；当前正在运行的便携包仍嵌入分类前记录，不能宣称其帮助界面已经同步更新。需在用户退出程序后安全重打包并复核，始终保留当时最新data。提交与远端发布状态以Git记录为准，不将本文写入时尚未执行的push宣称成功。


### 分类记录已推送与版本日期追加

分类记录与0.3.2运行改进已提交为ab6564fea07f840f9921daf2fa4c914949e5d317，并成功推送到原有main；当时git ls-remote与本地HEAD逐字一致，工作区干净。随后检测到用户程序已退出，按受保护的打包流程同步分类记录到便携包，即时完整性核验通过：30个运行文件、77个最新data文件、ZIP78项且不含data；旧包可从回收站恢复。实际EXE帮助、宽窄/深色布局及16项集成通过（help-layout-1794123183702、integration-1794123189908）。实际查看520浅色截图，分类、固定底栏和关闭按钮可读。

该轮测试结束后的旧data快照比较失败，差异为session缓存文件；其中代码缓存变动时间07:32:29Z早于本轮首次隔离帮助测试启动07:32:49Z。没有从快照还原或覆盖活动数据，也没有将该失败写成通过。下一次打包重新采集当时最新data作为保护依据。

用户继续要求每个版本带日期。本地七次Git提交没有tag或独立发布记录；以首次出现对应package.json版本的提交为依据，采用提交原时区UTC+08:00的“记录日期”，明确不是正式发布日期：0.3.2为2026-11-08（ab6564f），0.3.1为2026-11-08（41ebc89），0.3.0为2026-11-08（8af23aa），0.2.0为2026-11-08（d1e3eb5），0.1.1历史汇总为2026-11-07（f88efb8）。汇总日期不推定此前各功能的发布日期。

五组标题补日期，30条分类内容及已知限制不变。AGENTS.md同步日期来源、时区及无法核实则“日期待考”的维护边界；自动测试验证合法日期/明确待考、原文与UI一致、每项分类和当前版本。保留现有纯文本离线渲染，无新增生产代码或运行依赖。再次build、104/104单测及源码test:help通过。


### 2026-11-08：图表改动标记越界与版本日期

确认根因：Mermaid 折叠源码的 pre 高度为 0，其 code 子元素仍返回很高的隐藏折行坐标；旧逻辑把这些坐标画到后续未修改的标题和表格。修复只读取可见 pre 容器：图形预览按可见内容块标记，普通代码与展开源码按容器和视口裁剪显示行。不改变 Markdown、保存基准或差异判定，不关闭原有比较预算。

新增 npm run test:diagram-status，使用合成的多行接口表和 Mermaid，不将私人文档加入仓库。修复前测试明确失败（红线超出图表块）；修复后检查确有红线且不越界、滚入未改表格无红线、实际展开源码、未改保存保留 BOM/CRLF、两步撤销精确回到原始 Markdown、重做/保存和源码往返后恢复干净状态。实际查看图表及未改表格截图，图表连续红段与后方绿色轨道符合预期。隔离复现所用原文件与只读快照字节相同。

源码回归：build、104/104 单测、26 项逐行标记、16 项集成、layout、help、help-layout、25 项 tabs-undo、12 项 performance-budget 均通过。图表专项 6 项通过（diagram-status-1794129528023），日期和新增修复说明生成后再次执行单测和 help 通过。报告位于 test-output/diagram-final-checks.json 与相应 diagram-final 日志。

边界：即时渲染编辑仍可能规范化原 Markdown 的表格空白，既有 README 已说明；本轮对比确认未修改表格的规范化内容与可见文本保持一致，不将其宣称为编辑后逐字节保真。额外发现标题文字中直接插图可能破坏围栏边界；尝试 insertMD 后渲染回归失败，已完整撤回该候选变更，renderer.js 与原提交一致。README 明确建议先在独立空段落插入或使用源码模式，此独立问题未宣称修复。

首次打包和一次重试因官方 Electron SHASUMS256 下载 HTTP 504 失败，保护流程没有替换旧包。随后使用构建器支持的本地校验清单：来自锁定的官方 electron 45.2.3 npm 包 checksums.json，缓存 Windows ZIP 的 SHA-256 已独立核对为 489cd061908e697394b004298bf5ffd345c935d10e8ca197ba819f019ab2dec0；保持 TLS 与校验开启，未修改依赖或构建脚本，也未改用未知镜像。最终便携验证与提交状态见下方追加结果。

最终保护打包已成功，旧包送入回收站。替换后立即核验 77 个最新 data 文件逐字节哈希一致，27 个运行源码/生成文件与仓库一致，运行时 package 元数据与源码对应字段一致；ZIP 78 项且不含 data，ZIP 内 app.asar 与目录版一致。app.asar SHA-256：f7038b7bb56c7904a56a059c5d0424042104e8fded99d37811d1ba43a4f297df；ZIP SHA-256：4cd983811e50d7519751df84bfa0e74f5c9c3b3022bfbd5002004d7f1cc8f26b。完整性工具最初遇到 Windows ASAR 分隔符及构建器裁剪 package 开发字段的测试假设问题，修正为原生路径与运行字段对比后通过，未改动产物或放松源码比对。报告：test-output/diagram-portable-integrity.json、diagram-zip-integrity.json。

最终目录版实际 MdDoc.exe 使用隔离数据目录完成 test:diagram-status（6项）、test:line-status（26项）、test:help、test:help-layout、test:integration（16项），全部通过。已实际查看最终 EXE 的图表截图及 520px 浅色日期帮助截图。测试后重新核验包体和77个原data文件仍一致。报告：test-output/diagram-portable-checks.json；最终图表报告 diagram-status-1794130160204，帮助布局 help-layout-1794130253033。Git提交和推送结果以仓库记录为准。


### 2026-11-08：图表独立块插入边界修复

后续用户明确要求修复标题中插入图表的剩余边界并推送。图表按钮现将图表置于当前顶层内容块（跨块选区的末块）之后，已有空段落就地插入；标题、格式及选区内容保留。即时渲染继续使用已验证可保留 Mermaid 换行的插入接口，只调整独立段落边界，不采用曾导致换行丢失的 insertMD 方案。源码模式按 Markdown 块范围插入，不替换选区；EOF 未闭合围栏改为在围栏之前插入，保持原围栏文本不变。插入前刷新最后输入，前后分别划定撤销边界。图片、公式、目录的通用插入逻辑未改动。

新增 test/block-insertion.test.js 六项单元回归及 npm run test:diagram-insertion 真实 Electron 界面回归。修复前的标题插图测试确实失败（围栏语言被污染为中文）；修复后覆盖标题起中末、选区、跨块选区、粗体/链接标题、空段落、Setext、EOF、源码未闭合围栏、中文合成输入、紧接输入的独立撤销、连续两次插图、BOM/CRLF 保存/重开/备份和无改动保存。每张图断言 Mermaid 原始五行及换行、实际 SVG、标题不变、规范化 Markdown 仅增加图表和边界空白；源码插入另断言原始文本纯插入。所有文档均为合成夹具，数据目录隔离；不操作用户打开的文档或恢复草稿。

限制：即时渲染原有 Markdown 空白规范化行为没有改变；测试分别核对原始历史文本与规范化渲染文本，不以临时空段落 DOM 数量宣称字节保真。中文输入验证使用 Chromium 合成候选及提交事件，不能代替所有 Windows 原生输入法候选窗口实测。已有操作系统剪贴板点击限制仍见前文，未将本次图表通过扩大为该功能通过。未新增 JSON/TXT/C/H 支持。最终回归及便携包核验结果在下方追加。

最终源码检查全部通过：build、110/110 单元测试、6 项 diagram-status、26 项 line-status、16 项 integration、layout、25 项 tabs-undo、12 项 performance-budget、help、help-layout、8 项 code-boundary。记录：test-output/insertion-final-checks.json 及 insertion-final-* 日志。已有导出、未改动保存、关闭刷新、恢复和冲突保护均仍由对应回归覆盖。

已重新生成便携包；替换前后 77 个现有 data 文件哈希完全一致，27 个运行时源码/帮助文件和实际打包元数据与工作树匹配。ZIP 共 78 项，不含 data；其中 EXE、app.asar、README、CHANGELOG 和两份许可证文件均与便携目录逐字节哈希一致。app.asar SHA-256：a48c7bdc53e59972fb9ec49c74e1098c7bab46b3069e3975f4a2769fa143b1c5；ZIP SHA-256：f028b22994040cfedfbd05da9d63b726a330534c3f525da83a03961300c4eda8。报告：test-output/insertion-portable-integrity.json、insertion-zip-integrity.json。旧构建由项目安全打包流程送入回收站，未关闭任何用户进程，未覆盖原文档。

实际 dist/win-unpacked/MdDoc.exe 的图表插入专测 24/24 通过，零 renderer errors；报告 diagram-insertion-1794132220880/report.json。已查看该构建标题中部插图和保存重开截图：标题格式、五行 Mermaid 渲染、表格原值正常，重开后为已保存/逐行已同步状态。

实际便携 EXE 的 diagram-status（6 项）、help、help-layout、integration（16 项）也全部通过，记录于 test-output/insertion-portable-checks.json。已查看导出 PNG（源码与便携 EXE 字节完全一致）及便携 EXE 导出的两页 PDF：标题、表格、公式、流程图、时序图和状态图完整；HTML 校验清理后的图表标签，DOCX 解包核对标题、表格、中文段落及 Mermaid 原始源码，未宣称 Word 原生图形。所有验收结束后再次核对 77 个现有 data 文件、源码/帮助与打包哈希。未运行远端 CI，Git 提交及推送结果以实际仓库记录为准。


### 2026-11-08：短表紧凑布局及大图导出

短表原先仅调整列比例，总宽度仍固定 100%。合成三列表格在 1967px/2800px 窗口分别被拉到 1604px/2432px；新布局两者均为 369px，长文本表格仍使用可用宽度。沿用最多 32 行、64 列、每格 256 字符的采样和原有列比例，增加字体相对总宽度估算；长文本、图片/公式保持宽度，窄窗口用原生最小列宽避免单字挤出。无新增几何读取、ResizeObserver 或全表逐键扫描。Word 使用同一估算、明确默认 A4/11pt，表宽/网格/单元格一致且不超过 9026 DXA 正文宽度。

真实 Electron 专项已通过短表跨宽屏稳定、长表扩展、1051/1049px 临界、14/26px、宽屏阅读模式 26px、80%/125%/150%/200% 缩放、明暗、修改扩宽/撤销缩回、复杂合并/65 列回退清理、媒体保护、BOM/CRLF 无改动保存，以及 390–1800px HTML 导出和实际 PDF/PNG/Word 输出。报告：test-output/compact-tables-after-1794139379084/report.json；基线：compact-tables-before-1794138577045。首次候选超宽长表不足和 150% 缩放下的窄列问题均保留失败记录，修正后重跑通过，未放宽裁切断言。

额外布局探针在相同 2000 行四列表格比较原生 fixed/auto，26px 暖布局约 63.8–63.9ms 与 69.2–70.5ms，18px 暖布局约 3.4–3.8ms 与 4.2–4.4ms；冷测与暖测不可混同，不作为整机启动/内存性能结论。保持宽屏 fixed，仅窄窗口使用 auto，不将所有表改成全行自动列宽计算。报告：test-output/table-layout-modes-1794139234604、table-layout-modes-1794139288399。

大图导出已用合成六图文档复现：旧 URL 长 9,240,631 字符，实际 ERR_INVALID_URL。新 PDF/PNG 用非持久导出会话中的短随机内存 URL，仅授权对应主 frame 读取当前页面；脚本、网络、本地文件、应用资源、弹窗和导航继续阻止，成功/异常均撤销内存内容。合成 PDF 六页含六张不同图片，PNG 1040×3853 六处标识完整；正文首尾/表格、公式、Mermaid、取消、16000px 限制、加载/打印/写入失败和重试、权限撤销与监听清理通过，BOM/CRLF 原文不变。已实际查看 PNG 及 PDF 首尾页。报告：test-output/large-image-exports-1794139104126/report.json；新增四项生命周期/访问边界单测。后续完整回归、包核验与最终限制在下方追加。

表格/导出合并源码回归全部通过：build、118/118 单测、test:tables、layout、25 项 tabs-undo、12 项 performance-budget、26 项 line-status、help；另有 16 项 integration 通过。报告：test-output/compact-final-checks.json 及 integration-1794139202188。大图安全证据补强后 17 项实测再次全通过（large-image-exports-1794139825932）：活跃 URL 被同会话其他 webContents、iframe、session.fetch 阻止，同一所有者仍可读取；并发导出返回 busy，窗口/对话框数不增，释放后可重试。

已实际检查短表导出 PNG、两页 PDF，以及 Word 文本和表格 XML（短表 4510 DXA、长表 9026 DXA、两列小表 2464 DXA）；PDF 文本抽取跨正常换行核对，未声称桌面 Word 实际排版通过。表格/导出候选便携包曾先行生成；构建前 data 快照与构建后的当前文件不完全相同，因为偏好/缓存于 12:08:09–12:08:52Z 发生应用活动，晚于 12:07:47Z 快照、早于 12:09:29Z 包替换。没有把该陈旧快照比较写成通过，也未恢复覆盖当前 data；时间证据：test-output/compact-data-activity.json。用户随后确认工具栏整合，最终包将随其完成后再次构建验证，不能把此前候选当作含工具栏的最终交付。


### 2026-11-08：分组工具栏整合

用户随后确认将格式、图片/图表/公式/目录插入、字号/宽幅合并在第三行，上方保留两种编辑模式。实现复用原有控件及事件，不克隆编辑动作；窄宽按优先级收进“更多”，保留键盘焦点、原选区、原生标题/表格操作及源码模式边界。仅观察/测量工具栏和编辑框尺寸，不因正文输入扫描全编辑树。跨文档/模式清除旧选区，短窗口及仅高度变化会重算弹层空间。还修正历史图标更新到包装元素而非实际按钮，真实按钮现在随应用撤销/重做状态同步。工具栏专项、既有图表插入及提示回归由最终源码/便携验收记录确认。

最终工具栏源码专项通过 9 组功能和 7 种宽度/缩放组合，零 renderer errors（unified-toolbar-1794141303441）；图表插入 24/24（diagram-insertion-1794141147743）；既有提示回归 10 个悬停场景及模式/主题/键盘检查通过（toolbar-layout-1794141327357）。独立查看宽屏和窄屏“更多”截图，模式位于上方，格式/插入/显示同排且分组清楚。200% 缩放下原有页眉/状态栏溢出仍存在，本轮只保证所测工具栏及菜单在框内，不宣称整个界面均已优化。

合并源码最终回归：build、118/118 单测、test:tables、layout、25 项 tabs-undo、12 项 performance-budget、26 项 line-status、help、help-layout、8 项 code-boundary 全部通过，记录 test-output/ui-final-checks.json。源码稳定后已重新打包，本次新快照与替换后 77 个当前 data 文件哈希全部一致；28 个运行时源码/帮助文件、运行时 package 元数据与工作树一致。app.asar SHA-256：ed2a25741ee75ba79f455d6469dcf804f43ca8afe13d47b82990026e364eacfa；ZIP SHA-256：04dfb9b737efd18063f43f48eae6563b8703b3dcd8aab4b099d5640d544b0e26。报告：test-output/ui-portable-integrity.json、ui-zip-integrity.json。未修改 ASW 或用户原文档，未提交/推送。实际 EXE 最终验收结果继续下方追加。


最终便携 EXE 验收全部通过：test:unified-toolbar（9 组功能、7 种宽度/缩放组合，报告 unified-toolbar-1794141451574）、test:compact-tables（9 组，compact-tables-after-1794141481933）、test:large-image-exports（17 项，large-image-exports-1794141515234）、test:integration（16 项，integration-1794141527933）。汇总为 test-output/ui-portable-checks.json。已实际查看该 EXE 的 1320px 工具栏和 900px 深色“更多”截图，分组、模式位置及收纳均清晰。ZIP 的 78 个条目不含 data，抽核 EXE、app.asar、README、CHANGELOG、两项许可证文件均与便携目录一致。验收结束后再次核对 28 个运行文件、77 个原有 data 文件及包哈希，全部保持一致。未提交或 push；没有关闭用户进程或触碰 ASW/用户原文档。仍保留上文所述 Word 仅 XML/内容校验、200% 缩放下原有页眉/状态栏溢出的限制。

## 0.3.3 本地验证（2026-11-09）

本轮使用当前 Windows 工作区及锁定依赖，仅运行生成文档和隔离测试数据。初始工作区为干净的 741c962。没有修改个人 Markdown 文档；没有扩展 JSON/TXT/C/H 支持或调整模式切换栏布局。

- npm run build 通过，离线帮助含 542 项许可/通知。
- npm test：130/130 通过。首次记录标题使用了不符合仓库格式的“开发记录日期”，日期格式门禁失败；已改为“记录日期”并保留开发日期含义说明，完整重跑通过。
- npm run test:integration：富文本、离线资源、安全边界、无改动保存的 BOM/CRLF、编辑/备份、恢复及最后输入关闭均通过。HTML/PDF/PNG/DOCX 导出检查通过；实际查看编辑器截图、PNG 和 PDF 两页，DOCX 解包检查正文及嵌入图片。Word 中 Mermaid/公式仍保留源码，没有声称原生图形或公式转换。
- npm run test:tabs-undo：25 项通过，包含跨模式历史、多标签草稿、取消关闭、延迟切换、重名文件、目录联接别名和异常恢复。
- npm run test:performance-budget 通过：未变动滚动不做全文读取、预览变动不污染源内容、真实变动使缓存失效、源码无冗余镜像、DOM 线性增长与大文档源码优先。
- npm run test:first-batch 通过，包含大纲重名/Setext/源码标题更新、搜索焦点、替换撤销、保存与外部冲突。
- npm run test:layout 通过，覆盖 2007/1320/900 像素窗口、字号、源码模式和偏好持久化。
- npm run test:document-drop：9 项真实 Chromium 拖拽事件检查通过。文件拖到标签栏新增标签，保留源码和富文本最后输入、撤销历史；多文件/重复文件、坏文件后的有效文件、纯图片与混合文件均符合规则，合成页面事件不能打开任意路径。测试使用隐藏窗口，未操纵用户的系统剪贴板。
- npm run test:outline-navigation 通过：1501 标题各位置与全量定位 oracle 一致，普通标题测量上限 11 次，重复定位无属性变更；嵌套标题、未完成刷新时的结构修改、源码位置和重建撤销均覆盖。

源码报告：integration-1794195594790、tabs-undo-1794195673722、performance-budget-1794195748731、first-batch-1794195817004、layout-1794195888298、document-drop-1794195964160、outline-navigation-candidate-1794195134209（均位于 test-output）。性能 A/B 的全部 12 个样本完成；数字与限制见 PERFORMANCE.md 和 benchmarks/2026-11-09-outline-navigation.json。没有把单次预热几何诊断当作完整渲染提速，也没有声称解决约 1 GiB 的大文档内存或秒级全文转换。
### 最终便携包

0.3.3 实际 EXE 确认 isPackaged=true，拖入 9 项、加强后的大纲测试及完整主集成再次通过。大纲额外先记录真实滚动事件选中的标题，再运行全量几何 oracle，七处均一致，避免仅验证预热后的手动调用。实包报告：document-drop-1794196599161、outline-navigation-candidate-1794196872767、integration-1794196732249。

release-integrity-0.3.3.json 校验 31 项源码/离线资源与包内字节、版本元数据和随包说明一致；ZIP 78 个条目，关键文件与便携目录一致，不包含 data。该工作区打包前没有 dist，旧便携数据为 0 个文件；所有验收使用隔离目录。ZIP 为 161254684 字节，SHA-256 d0f19bca947fa586802cf28eca6d4c5cfcff17e9c4556067d565123777ff5a4e；app.asar SHA-256 989de4b1e206888baeae6eee7f8951956b9045fb56a3c5784a7edec933d7e25b。


## 0.3.4 本地验证（2026-11-09）

基于干净的99a63ef工作区，调整标签栏布局并将Mermaid改为按需加载。没有新增文件格式支持。

- build通过；133项单测通过，新增安全配置覆盖与固定哈希构建适配检查。版本标题分隔符初次不符合既有解析器，修正后完整重跑通过。
- document-bar专项覆盖2007/1320/900/840宽度、17标签横向滚动、模式按钮、原生菜单accelerator注册和派发、专注模式及单编辑器生命周期；不将菜单派发表述为操作系统物理按键。wide/laptop/narrow截图已目视检查。报告document-bar-1794204022263。
- 既有layout回归通过，包含字号、宽度和偏好持久化，报告layout-1794198937664。
- lazy-mermaid七项通过：普通启动/导出不加载库；三类图表共用一次加载；strict配置；模式/主题/标签保留未保存内容；净化导出；恶意init不能放宽策略；源码优先文档首次导出和无HTTP请求。报告lazy-mermaid-1794204247333。自定义协议不进入Resource Timing，加载次数改为实际script插入观察。

延迟专项：lazy-mermaid-1794204295276在首次Mermaid.render额外延迟1600ms后仍7项通过。最初使用约462KB单段正文的导出长时间未完成，已停止该测试实例；同体量短段夹具通过。单段病理成本未定位修复，未计为通过或承诺已解决。

主集成integration-1794204347826通过（BOM/CRLF、编辑保存/备份、安全边界、HTML/PDF/PNG/DOCX、恢复、最后输入关闭）；编辑器与PNG、PDF两页已目视检查，DOCX解包确认中文、Mermaid源码和嵌入图片。tabs-undo-1794204404948、performance-budget-1794204421903、document-drop-1794204435937全部通过，拖入新标签行为在合并标签栏后仍保留。

断线前图表插入回归未完成，重连后完整重跑diagram-insertion-1794205514314通过，包含连续点击、独立撤销、BOM/CRLF、备份及保存重开。

### 最终0.3.4便携包

实际EXE的lazy-mermaid-1794206114745、document-bar-1794206130710及integration-1794206141629均通过。实际EXE启动/内存A/B共18次完成，旧版resources-1794205721163、新版resources-1794206032979；小文档与1MiB中位数略快，100KiB反而较慢，不宣称整体启动提速，完整限制见PERFORMANCE.md。

完整性校验通过：31项源码/资源与包内一致、ZIP关键文件与便携目录一致、78条目，不含data；打包前data为0文件，原构建移入回收站。ZIP 161255046字节，SHA-256 7d180cbbcb4add95a5ff84f52f9ff3c831500cacf51c0d781813004a19f5490e；app.asar SHA-256 36e5d04eab3ba092b422fa574e2e101e1faf908c44cb6e29ca12c5d8f2160c77。


## 0.3.5 本地验证（2026-11-09）

初始为干净b9283f3。140项单测通过，包含6项打包入口/资源排除检查及gzip恢复全部许可字节一致。源码help回归和integration-1794207024982通过，覆盖完整离线许可、菜单/焦点、安全边界、编辑保存/备份、恢复及HTML/PDF/PNG/DOCX导出。真实便携data73文件先做SHA-256快照，仅用于保存性校验，不提交或公开用户内容。

最终实包isPackaged=true：help、integration-1794207375793、lazy-mermaid-1794207464703、document-bar-1794207492496和document-drop-1794207506510均通过。导出PNG与此前已目视0.3.4基准字节一致；新PDF两页目视正常，Word正文、Mermaid源码及两项媒体解包核实。HTML含动态SVG标识，不要求跨运行字节完全相同，集成验证图中文字及净化安全。

完整性检查通过：31项源码/资源与包匹配、73个现有用户data文件哈希全部保留、ZIP不含data。ZIP 159960906字节，SHA-256 7fcecb79f3ac2287e601cf6775d8585263702ede5d421740eadf767cf812d201；app.asar SHA-256 fbcefdf1b816d347c448a6a1a27bf74e313ec445f40d012bd20e2e3691891322。实际大小与限制详见PERFORMANCE.md及benchmarks/2026-11-09-package-footprint.json；本轮未提交或push。


## 0.3.6 callout 验证（2026-11-09）

160项单元测试通过。源码 callout-integration-1794210453474 验证提示框、全局引用、图表/公式、安全标记、原始 BOM/CRLF 无编辑保存、模式往返、HTML/PDF/PNG/DOCX 和大文档源码模式导出。PNG目视确认公式上标、列表、表格、图表和提示框正常。integration-1794210478408、tabs-undo-1794210544551、performance-budget-1794210568914、document-drop-1794210591552、layout-1794210604121 全部通过。仅使用合成测试文档；用户取消的架构图检查未继续。

最终0.3.6真实EXE：callout-integration-1794210954437、callout-editor-1794210981956（20项）、integration-1794211004536、help、performance-budget-1794211076753全部通过。双美元公式围栏精确保留，外部/内部编辑、复制剪切、撤销、Chromium组合输入、异步预览取消和DOM释放覆盖；未声称覆盖所有系统IME。发布完整性核验36份源码/资源匹配、73份现有data逐一哈希保留、ZIP无data且关键文件与便携目录一致。ZIP 159967776字节；SHA-256 e7abf8a807a609a513e1b267b096c6e1a57ca8a3473465cd487874d1dd0e9a80；app.asar SHA-256 508d94f2d7e7f3ef91109b3144aef1bd5808035d5a2a98506c351977ca1ee58a。未提交或push。


## 2026-11-10：无变化草稿同步源码回归

`npm run build` 通过；`npm test` 173/173 通过，其中 `test/change-sync.test.js` 新增 9 项真实 handler 定向测试：无变化计数、pending 保留、写入与删除失败重试、同文 dirty 转换、clean 原文、Unicode 容量/非法调用/关闭标签、跨标签恢复与活动标签回退。独立审查发现并修复活动标签恢复差异后，复跑隐藏窗口回归：

- `npm run test:tabs-undo`：25 项通过，`test-output/tabs-undo-1794310748700/report.json`。
- `npm run test:integration`：通过，`test-output/integration-1794310759478/report.json`，覆盖原始 BOM/CRLF、保存/备份、导出、安全边界、恢复和即时关闭刷新。
- `npm run test:performance-budget`：12 项通过，`test-output/performance-budget-1794310712403/report.json`。

测试使用隔离的合成数据及隐藏窗口；未使用用户剪贴板。容量扫描完整保留，确定性局部收益及限制见 PERFORMANCE.md；本阶段未改 renderer IPC、未打包发布、未覆盖 dist，既有 `scripts/release-benchmark-owned-process/` 不属于本阶段。


## 0.3.7 便携版本验收（2026-11-10）

本次为 Electron 稳定补丁版本，不接入 .NET 原型或实验性粘贴模块。实际产品变化见 CHANGELOG；版本号、锁文件、README、运行时版本、离线升级记录与 ZIP 名称一致。

- 源码：npm run build、npm test（173项）、test:integration、test:tabs-undo（25项）及 test:performance-budget（12项）通过。报告分别为 integration-1794311186380、tabs-undo-1794311242667、performance-budget-1794311261368。
- 打包：npm run pack 先在 test-output 隔离目录生成，再按脚本二次检查运行进程、保留 data、回收旧构建并替换 dist；未关闭用户窗口。
- 真实 EXE：设置 MDDOC_EXECUTABLE=dist/win-unpacked/MdDoc.exe，隐藏且使用隔离数据运行 integration-1794311429065、tabs-undo-1794311488121、performance-budget-1794311504973，全部通过。预算测试确认 isPackaged=true、version=0.3.7。标签测试的最后两项启动恢复/关闭干净标签仍通过源码恢复 harness 注入对话框，不宣称为打包 EXE 的启动恢复验证。
- 离线帮助：真实 EXE 的 test:help 通过；关于页版本、升级记录各版本/日期、完整许可、纯文本安全、焦点恢复与关闭后释放均验证。
- 导出：真实 EXE 的 HTML 包含图表标签和内嵌图片；PNG 已目检中文、表格、三种图表与公式，PDF 首页已目检；DOCX 解包检查正文、图表/公式源码和嵌入媒体。未逐页目检全部 PDF，未在 Word 桌面打开 DOCX。
- 完整性：36个源码/资源逐字节匹配，73个原有 data 文件数量和 SHA-256 均保留；ZIP 78项且无 data，六个关键文件与便携目录逐项匹配。报告为 test-output/release-integrity-0.3.7.json；私有 data 快照仅留本机，不提交。
- ZIP：159968546 字节，SHA-256 f1b9a058508ee301c0b82f336eac7060c046d7931c0aced7cad5bc054fe9c390。
- app.asar：SHA-256 4b9644adab98ed2e5c781278c869cbe89db71df586a168138592acf11ffd6e62。
- MdDoc.exe：SHA-256 434b00bb22ccf3898d64055798a9d0186b4c1ecafbc32075811d3ec718a148c3。

边界：本轮未进行可见桌面测试，未访问剪贴板、未扫描其他进程命令行。未重新测量冷启动、工作集或私有提交内存，不将确定性预算通过解释为新的速度或内存提升幅度；仍遵守 PERFORMANCE.md 的既有成本与限制。


## 2026-11-10：Home 字符统计分片源码验证（未发布）

- 新增 document-statistics 单测 6 项：遍历 Unicode 码点及孤立代理字符与原算法对照、所有空白/组合字符/代理对片界、空文档、完成及运行中去重、快速编辑、同文本不同文档、取消/旧回调/A-B-A、固定片界与时间检查。
- 专项命令 node scripts/document-statistics-check.js。首次隐藏窗口 locator.fill 合成长文本发生可操作性等待超时，未记通过（statistics-electron.log）；改用合成 input 事件驱动现有源码输入管线后完成，非真实键盘延迟验证。报告 document-statistics-1794313511690/report.json 含 5 项功能检查与交替 A/B。
- 补充 node scripts/document-statistics-check.js --functional-only：6 项通过，报告 document-statistics-1794313593336/report.json；2 Mi UTF16 源码优先文档在延后 125ms 后断言统计仍未完成，再执行真实 switchTab/loadDocument，等待 700ms 验证旧统计未覆盖新文档。覆盖短文 A-B-A、Unicode/阅读时间、草稿文本/脏状态与 undo/redo。
- 源码 build、npm test（179 项），以及隐藏隔离数据的 integration-1794313547821、tabs-undo-1794313600795（25 项）、performance-budget-1794313610428（12 项）通过。未改保存/编辑行为，原回归覆盖最后输入刷新、保存/外部修改取消、恢复与跨标签历史。

本次源码验证未 pack、未替换 dist、未操作个人 data、剪贴板或用户窗口。未测可见桌面/真实键盘性能、进程 CPU、启动或内存；计时样本关闭后台节流，限制见 PERFORMANCE.md。

## 2026-11-10：Home callout 引用上下文快速返回源码验证（未发布）

- renderer 的延后输入刷新仅在存在 `:::callout` 字面串时考虑引用解析；无字面串时释放原单项缓存，实际提示块预览保持惰性解析。解析器、引用定义规则、导出和编辑器注册集合未改。
- 新增5项单元回归：无指令零解析/缓存释放、首次预览及删除后重插的新定义、活动提示块引用更新/删除、源码模式/无session不做工作、BOM/空白/大小写语法与literal必要条件。npm test 184/184通过，npm run build通过。
- node scripts/callout-reference-check.js：7项通过，报告 callout-reference-1794316064794/report.json；初始33,658 UTF16、候选输入后33,659 UTF16的无literal富文本的真实延后onInput/flush回调零解析。首次插入、删除最后块、修改定义后重插、引用更新与undo/redo、跨标签均检查实际预览链接。输入通过脚本/API驱动，不是实际键盘速度测试。完整公开夹具、预热/测量原值、旧版一次解析与候选零次对照见 benchmarks/2026-11-10-callout-reference.json。
- npm run test:callout-editor：20项通过，callout-editor-1794316095548/report.json，含真实Electron富文本内外编辑、撤销、源/富文本往返、跨标签、Chromium组合输入和异步预览生命周期。复制/剪切使用内存DataTransfer合成事件，不访问系统剪贴板。
- npm run test:callout：callout-integration-1794316116707/report.json通过，含全局引用、原始文本不变保存、模式往返、净化、实际HTML/PDF/PNG/DOCX导出及源码优先导出。此次未新增导出图像目视检查。

测试全部隐藏窗口且使用隔离合成数据；未操作个人data、系统剪贴板或用户窗口，未pack、未覆盖dist。首次大DOM诊断未完成，不列为通过；测量范围和保守literal误命中限制见PERFORMANCE.md。补充通用回归已完成，见下；仍不声称CPU、内存、启动或便携包新增成绩。


补充源码通用回归：npm run test:integration（integration-1794316273449/report.json）、npm run test:tabs-undo（25项，tabs-undo-1794316324066/report.json）及 npm run test:performance-budget（12项，performance-budget-1794316332813/report.json）全部通过。仍为隐藏窗口和隔离合成数据，预算报告确认packaged=false、版本0.3.7。覆盖最后输入关闭刷新、保存/外部修改取消、恢复、跨标签历史和既有确定性性能约束；未打包或替换dist。


## 2026-11-10：超预算保存基准优化（Home 源码阶段）

- node --test test/saved-baseline.test.js：4 项通过，覆盖 399999/400000/400001 边界、CRLF/孤 CR、BOM/零宽空格、null、复用空串、当前缩短不绕过旧基准预算、保存缩短后的重建及四入口约束。独立完整 unit 回归为 188 项通过。
- node scripts/saved-baseline-check.js：10 项通过，报告 test-output/saved-baseline-1794317355107/report.json。真实合成 BOM+CRLF 文件源码/富文本未编辑保存逐字节一致；源码修改转富文本、富文本保存与撤销回 clean、跨 tab、超限保存基准下缩短仍未知、缩短保存恢复标记、真实隐藏窗口关闭中先保存当前大 tab 再取消另一 dirty tab、普通关闭取消、超限 raw 配短 canonical 不创建离屏 units，以及无 renderer 未捕获错误。
- 初版专项脚本直接发 close-flush 时没有设置主进程 closeRequested，不能算作关闭验证；扩展部分保存断言后暴露这个 harness 问题，已改为 BrowserWindow.close 触发真实关闭握手，上述最终报告为修正后完整复跑结果。
- 3 对交替源码性能诊断全部完成，公开证据 benchmarks/2026-11-10-saved-baseline-budget.json；复现方法与测量限制见 PERFORMANCE.md 本阶段。
- 独立终态回归全部通过：npm run build；npm test（188 项）；integration（16 项，test-output/integration-1794317294129/report.json）；tabs/undo（25 项，test-output/tabs-undo-1794317358798/report.json）；performance-budget（12 项，test-output/performance-budget-1794317380554/report.json）；line-status（26 项，test-output/line-status-1794317399545/report.json）。完整日志：test-output/baseline-validation-1794317267498。
- 独立回归前后源码 SHA-256 一致：renderer.js 为 9437C4C702D9B2093B39A14C6D08AE9B57376EFDE4AA972C106E7234946E19AB，line-status.js 为 988274EC9FDB089DF51A16E74F152E8287C198248C01C173E93EA6C33774B81A。本次仅补验证记录，没有修改已验证源码。
- 此阶段没有版本号变更、打包或替换 dist。上述为隐藏窗口、隔离测试数据下的源码回归，不代表已验证新的便携发布包或可见桌面体验。

## 2026-11-10：大文档小历史差分源码验证（未打包）

- 修改仅为 `src/ui/document-history.js` 中有界独立 UTF-16 差分复制；分组、redo 失效、trim、计费及最后超预算操作仍可撤销的原契约不变。全文/大差分不额外复制，安全配置和 runtime 不变。
- `node --test test/document-history.test.js`：11/11 通过，含新增 3 项，覆盖 65,535/65,536/65,537 与 1Mi 父串、0/1/12/13/32/64/4,095/4,096/4,097 差分、中文/孤代理/拆代理、全文替换、合并后的选择恢复、redo 失效、字节与数量裁剪、最后超预算操作撤销/重做。
- 隐藏真实 Electron renderer 机制检查 16/16 通过，记录每次实际差分长度；各 renderer 还执行中文及孤/拆代理检查。固定基线和候选的 SHA 与产品文件一致。该检查不是 Electron RUN_AS_NODE 的替代推断。
- 实际应用源码输入处理管线以 setRangeText + 合成 input + 每次 await flush 执行 40 次替换，自然与强 GC 各三对交替，共 12 样本；全部完成 40 次 command undo/redo，文本和统计一致。不是物理键盘输入测试，也未测可见延迟。
- 证据、方法及局限见 `benchmarks/2026-11-10-history-detachment.json` 与 PERFORMANCE.md 同名章节；源码输入外部字符串在强 GC 下不再被小差分保留，不等于自然应用 RAM 显著下降。自然私有提交/工作集和时延存在明显样本波动，不宣称总体加速或内存上限。
- 可复现脚本 `scripts/history-retention-check.js` 接受 git archive 基线目录，固定旧 SHA 并记录双 SHA；整理后的脚本通过语法、fixture-only 校验及 mechanism-only 的 16 组复跑（test-output/history-retention-1794318849012/mechanism.json）；归档计量来自整理前同流程 harness，整理后的完整 pipeline 未重复计量。独立通用回归已全部通过：npm run build、npm test（191 项，含 history 11 项）、integration（16 项，test-output/integration-1794318623491/report.json）、tabs/undo（25 项，test-output/tabs-undo-1794318674584/report.json）、performance-budget（12 项，test-output/performance-budget-1794318685722/report.json）、search-history（4 项，test-output/search-history-1794318694384/report.json）。独立日志：test-output/history-detachment-independent-1794318618591/validation.log；回归前后产品与 unit 文件 SHA 一致，主任务另复跑 history 11 项通过。
- 产品文件冻结 SHA-256：document-history.js `cca8ff574f82a9b5126de982dd982b7bd4a0a2de9f1b86c6439ea78e95bf1b89`，document-history.test.js `be4de52df89b46c7665b40342a94592d8ad4c8bf95ec929638ea0dbd73ffe135`。git diff --check 通过。本次未接触现有 data、用户窗口或剪贴板，未 pack 或修改 dist。

## 0.3.8 Home 便携汇总验证（2026-11-10）

从干净 ad1b82e 汇总四个已验证源码阶段，没有升级依赖、修改 Lute 或变更产品运行路径。核对 Home 原有 dist 的 app.asar 后确认旧产物实际为 0.3.2，而不是源码当时的 0.3.7；旧交接中的 Office 产物不能当作 Home 实包。各历史阶段“未打包”描述仅适用于当时，0.3.8 已包含这些改动。

- npm run build 与 npm test（191/191）通过，日志 test-output/release-0.3.8-build.log、release-0.3.8-unit.log。
- 三个现有专项仅增加 MDDOC_EXECUTABLE 选择及实际 version/isPackaged 输出；默认源码路径重新通过统计功能6项、引用7项、保存基准10项。新增 scripts/history-detachment-check.js 复用真实应用初始历史（2 MiB预算），合成1MiB源码文本40次分散替换、40次command撤销/40次重做逐字一致，逻辑历史10,240字节；另4组Unicode/孤代理检查通过。它不测GC、CPU或内存。源码日志为 release-0.3.8-source-*.log。
- 首包真实EXE顺序运行10组：integration 16项、tabs-undo 25项、performance-budget 12项、line-status 26项、search-history 4项、统计功能6项、引用7项、保存基准10项、上述历史专项及help，全部通过。统计/引用/基准/历史与预算日志确认0.3.8、packaged=true。汇总 test-output/release-0.3.8-exe-checks.json，详细日志 release-0.3.8-exe-*.log。
- tabs-undo 的最后恢复启动与恢复后的关闭检查仍使用源码入口harness注入恢复对话框；前段真实EXE检查恢复文件写入，但不把最后的源码harness声称为实包启动恢复验收。
- 实包首轮报告：integration-1794320379900、tabs-undo-1794320433543、performance-budget-1794320441886、line-status-1794320450159、search-history-1794320508706、document-statistics-1794320514436、callout-reference-1794320524055、saved-baseline-1794320534892、history-detachment-functional-1794320540850、help-1794320556186（均在test-output）。
- 已实际查看首包隐藏UI的表格改动标记截图、生成PNG及PDF全部两页；中文、代码、表格、本地图片、公式、流程/时序/状态图与末段完整可读。HTML检查相应正文、嵌图/图表/公式及无script；DOCX解包检查正文、表格文本与嵌入图片，公式/图表仍保留源码。未声称桌面Word排版检查或可见窗口检查。

首包ZIP SHA-256为a3e3104e9f0a5ccd59f01e6c1bd06f2f51d7d48241c6b14439e2c26a0f9d5607，完整性记录test-output/release-0.3.8-first-package-integrity.json。复核发现README末节遗留“源码阶段未打包”的旧说明，已明确更正为0.3.8已包含，并通过第二次正常npm run pack重建，不手工修改ZIP。最终包身份、重跑检查与data保护结果见下方最终核验记录。

边界：全部使用隐藏窗口和隔离生成数据，未使用系统剪贴板、可见桌面或用户文档。本轮未测冷启动、自然RAM、长期CPU或物理键盘到屏幕延迟；调用脚本/API的功能断言不等于实际键盘性能。引用脚本附带的局部计时不作为新的Release性能保证，原源码仪表及强制GC证据的适用限制不变。

### 0.3.8 最终核验

第二次正常pack成功后，最终EXE再次完成16项integration（integration-1794320686446）和离线help；日志为test-output/release-0.3.8-final-integration.log、release-0.3.8-final-help.log。最终191单测再次通过。第二次包的EXE和app.asar SHA-256与首包完全相同，故首包10组功能回归对应相同产品字节；README更正后的最终包另作上述实跑。

最终test-output/release-0.3.8-integrity.json：454个包内src文件/离线资源与当前构建逐字节一致，运行元数据及随包文档一致；ZIP全部76个文件CRC与解压目录匹配、无data，解压发行内容399906119字节。初始77个data文件（包括存在的恢复文件）在两次打包和全部实包回归后逐项SHA-256一致；私有清单只留本机test-output，未提交。

- ZIP：159970713字节，SHA-256 84483ad31a7b4dd3aee2348d90a5811a0ae7fbedfc4b7918b34b7807899eb321。
- app.asar：SHA-256 5b947ec34bae35bbd96dce90d4cda0495ceeb2d352b7e4d4a99ce340ee19539d。
- MdDoc.exe：SHA-256 fa297725a3ba39b731f0111e2222a02d2b7dfadfe10859c8530244b7e861a924。

最终dist根目录仅win-unpacked、MdDoc-0.3.8-Windows-x64.zip与builder-debug.yml，无版本子目录或旧ZIP。两次均由scripts/pack.js先隔离stage、前后检查运行中EXE、ZIP完成后复制data，再将旧发布条目送回收站；未永久删除。首次builder加载本地模块较慢但同次完成；完整性脚本初次ASAR路径使用斜杠导致检查失败，改用Windows路径分隔符后完整重跑通过，没有改包或放宽断言。最终git diff --check通过，提交与push状态以Git记录为准。

## 0.3.8 实包恢复与原生键盘阶段验收（记录日期：2026-11-11，UTC）

在冻结 main/255531a 的同一份 0.3.8 实包上补充验收；EXE 和 app.asar 的 SHA-256 与上节最终产物相同。本阶段只补验证记录，不修改产品、依赖或包，不把记录日期当作发布日期。测试使用隔离合成文档和独立数据目录，不访问用户文档或系统剪贴板。

### 真实异常退出后的实包恢复：通过

- 真实 EXE 正常编辑生成两份不同的未保存草稿：约 420 KiB 的 A 和无末尾换行的短文 B。异常结束前逐项核验 version 2 恢复文件的全文、顺序、活动索引及路径/BOM/换行元数据，只异常结束已核实的自有测试进程。
- 用同一 EXE 和隔离目录重启，官方桌面工具在真实原生“恢复草稿”框中确认恢复；没有注入或替换对话框，也没有改为源码入口。成功续验实际完成于 2026-11-10 23:52 UTC，此处补记结果。
- 在切换任何标签前先读取活动草稿，确认仍为 B（索引 1）。两份草稿的 bootstrap 原文、源码文本和逻辑历史均与各自完整预期逐字一致；两份均为 dirty=true、path=null，A/B 的 CRLF/LF 元数据保留。富文本实际序列化结果另与规范化 Markdown 比较通过，不要求 raw 与 canonical 相同；B 原文的无末尾换行特征保留。
- 原合成文件、恢复快照、EXE 和 ASAR 哈希未变，自有进程全部退出。不要求旧文档 ID、撤销栈或光标在恢复后保持。
- 本机证据：test-output/real-packaged-recovery-1794351187108/RECOVERY-PASSED.md 及 resume-verify-continue-1794354720681.json。之前的几何受阻尝试仍保留，不能改写成当时已通过，也未证明由另一个崩溃报告窗口导致。此前 tabs-undo 的源码恢复 harness 限制仍适用于其原有报告。

### 可见源码单字符原生键盘撤销/重做：通过

- 用户将隔离测试窗口置前后，官方桌面工具的新截图和可访问性信息可用。本次没有重复 Raise；使用其原生应用按键接口执行 Ctrl+End、7、Ctrl+Z、Ctrl+Y，不使用 CDP 键盘、合成 input 或剪贴板替代输入。
- R0 保留原末尾换行，R1 为 R0 后追加单字符 7。四阶段 R0 → R1 → R0 → R1 均连续两次逐字核对完整 raw、source 和 history，同时核对同一文档、原测试路径、源码模式与 dirty=false/true/false/true；撤销/重做计数依次为 0/0、1/0、0/1、1/0。
- 这是原生按键路径的功能验收，不是用户物理敲键到屏幕的延迟测量。事件日志记录 7 的可信 keydown/beforeinput/input；z/y 没有出现在 renderer 日志中，其证据为官方按键调用和随后的全文/历史变化，不虚构完整事件链。
- 原合成文件、EXE 和 ASAR 未变。六分钟协作期限结束后退出自有实例，全部已记录的应用、启动器和观察器进程均退出。之前截图仅返回桌面背景、Raise 激活失败的那次仍为“输入前受阻”，不是产品撤销失败；本次成功不解释之前的根因。
- 本机证据：test-output/keyboard-ime-assisted-1794358330243/RESULT.md、report.json 和 final-cleanup.json。系统中文 IME 候选仍未验收：独立空稿虽已准备，但期限内未收到输入法切换确认，没有发送拼音或选择候选。完整可见跨源码/富文本/标签撤销矩阵未覆盖。

### 隐藏实包资源基线：有限诊断

已完成 32/420 KiB 普通与混合文档共 4 档、每档 3 次的 12 样本；混合负载固定 12 张表和 24 条公式，长档主要增加普通正文，并非等密度复杂负载。保留全部样本，使用自然 GC、固定 15 秒观察和按自有进程累计 CPU 秒差计算；私有提交不等于物理 RAM，新进程/新目录启动不等于冷磁盘缓存，预览 DOM 就绪不等于完成屏幕绘制。连续编辑使用闭环 CDP 按键，不能与上述原生键盘功能验收混称。

首个启动器清理等待超时，启动器与主进程后来确认已退出，但当时准确退出时间未知，存在早期样本可能重叠的限制。因此这批只作有限诊断基线，不称严格受控成绩；没有旧版本同场景对照，不得据此声称性能改善、稳定内存下降或长期无泄漏。原始报告和全部限制保留在 test-output/packaged-usage-baseline-formal-1794326180566/REPORT.md、report.json 与 summary.json。

本次文档提交仅执行内容复核、UTF-8 检查和 git diff --check；不重复完整功能/性能测试，也不重新 build 或 pack。本机 test-output、私有清单和包均不提交。

## Git 便携目录分发验证（记录日期：2026-11-11，UTC）

按用户要求将最新完整 `dist/win-unpacked` 纳入普通 Git，包含 EXE、DLL、全部 locale、离线应用资源和第三方许可证；不使用 Git LFS。新增发布白名单，保持 data、恢复草稿、缓存、调试输出和本地 ZIP 不跟踪。生成目录使用 binary 属性，保留构建原字节，不作换行转换或文本合并。README 说明直接运行、关闭后更新和首次 pull 遇到旧未跟踪 dist 的安全迁移办法。

- `npm run pack` 通过，沿用隔离构建、原 data 保留和旧构建回收站流程；未改产品源码、版本或依赖声明。
- `npm test` 最终 194/194 通过，包括新增 3 项 Git 白名单、个人数据排除、二进制属性回归。
- 完整运行目录 76 文件、399907592 字节。454 个包内 src/离线资源与当前构建逐字节一致；301 个依赖文件逐字节比较，依赖 package.json 按名称、版本、运行入口和依赖字段语义核对（builder 会裁剪开发元数据）。包内路径仅为 src、node_modules 和应用 package.json。
- 本地 ZIP 的 76 文件全部 SHA-256 与运行目录一致，无 data。此次前后本机 73 个 data 文件逐项哈希不变；私有清单仅留本机 test-output，不提交。
- 从 Git 索引独立检出完整目录，76 文件 SHA-256 全部匹配；直接启动其中 EXE，通过 16 项集成测试及离线帮助检查，使用隐藏窗口和隔离合成数据。报告为 test-output/integration-1794377423418/report.json，汇总日志在 test-output/git-portable-publish；未做本轮可见桌面/Word排版或性能测量。
- MdDoc.exe SHA-256：afb15c036ad9c95fe6e80a2a1fe9f5928fd67f71ace2080134ad1ead329932ba。
- app.asar SHA-256：3266d7b49520a5c5e8738dfba5581fee6d8452325f5315f5e1cea8946df618e4。

上述为本次重建和独立检出验证，不沿用旧包哈希；服务端推送与全新远端 clone 的完成状态以实际 Git 操作结果为准。普通 Git 历史会保留旧二进制版本，首次 clone 的体积和用时会增加。

## 0.3.9 代码复制修复与实包验证（记录日期：2026-11-11，UTC+08:00）

本阶段修复即时渲染代码块及提示块内代码的复制按钮。使用 Vditor 官方 renderMenu 回调绑定自有事件，仅接受可信输入和已登记控件；复制临时选区放在编辑器外，避免正文复制格式化器覆盖代码内容，完成后移除临时控件并恢复方向选区、焦点和滚动。支持 Tab、Enter、空格和连续点击；失败不显示成功。提示块的快速双击不会误展开源码。没有修改 CSP、权限、IPC、依赖或既有固定哈希构建补丁。

- npm run build、npm test 通过，完整单元测试 201/201；源码 npm run test:integration 16 项通过。
- npm run pack 通过。先隔离构建，复制当时最新的 data，再将旧发布文件送回收站；dist 仅保留当前 win-unpacked、0.3.9 ZIP 与 builder-debug.yml。打包前重新快照的 75 个 data 文件逐项 SHA-256 不变，原有 5 个未跟踪性能工具文件也未变。
- 最终 EXE 的 12 组隔离隐藏回归全部通过：integration 16、tabs-undo 25、performance-budget 12、code-copy 小/大各 12、code-boundary 小/密集各 8、callout-editor 20、layout、search-history 4、line-status 26、help。使用 MDDOC_EXECUTABLE 指向 dist/win-unpacked/MdDoc.exe；复制及代码边界报告记录实际 app.asar、0.3.9 版本及哈希。tabs-undo 的最后恢复段仍是源码 harness，不冒充真实异常重启恢复。
- 复制专项包括嵌套 SVG 可信点击、真正的浏览器 Tab 遍历和焦点环、Enter/空格长按、false/throw 失败、合成事件拒绝、离屏/重建、Unicode 与空行、跨模式/标签、编辑后 undo/redo、提示块异步更新和双击。小样本 107 字节；大样本 1,152,407 字节，以长正文加代码块验证，不将其称为等密度代码性能基准。另有超过 1 MiB 的密集混合/代码边界正确性回归。
- 复制测试在内存中替换写入边界，并派发冒泡 ClipboardEvent/DataTransfer 核对最终有效载荷；没有读取或覆盖系统剪贴板。真实操作系统剪贴板粘贴、系统中文 IME、完整可见跨模式/多标签撤销矩阵仍未验收。CDP 组合输入只验证 Chromium 事件路径。此前 0.3.8 跨电脑拉取由用户回报通过，不算本版自动跨电脑复验。
- 先前源码小/大组在“零 CSP 警告”断言处失败，报告 code-copy-small-1794383530454、code-copy-dense-1794383535890 保留。受控重建专项 code-copy-small-1794383846888 记录两条被阻止的 script-src-attr（source=mddoc、line=9、sample 为空），随后点击和 Enter 没有新增。最终完整组记录重建警告、确认控件内联属性已清除，且每次实际激活不新增违规；不宣称全程零 CSP 警告或精确定位到某一上游语句。
- 最终便携启动核对版本 0.3.9 与隔离数据目录，捕获并检查浅色/深色代表性界面、代码按钮及离线 HTML；检查完整 PNG、PDF 两页和 LibreOffice 渲染的 Word 一页。中文、代码、表格、图片和图表可见，Word 公式/图表仍按已注明范围保留源码。未进行新一轮冷启动/内存基准，不据功能回归声称整体性能改善。
- 455 个包内 src/离线资源与本机最终构建逐字节一致；ZIP 的完整 76 文件与运行目录逐字节一致，共 399914910 字节，不含 data。ZIP 159973358 字节。个人数据、原始测试报告、截图、ZIP 和调试输出不提交 Git。

最终产物 SHA-256：
- MdDoc.exe：a8d4dd3bfc2a44f17b1dfa064e5542bc0e5283c206b12010dd52af1e8887fa25。
- app.asar：fdc7742c57493c41318fb7bd2ed5637b9986ace2ff285f2ba7925888c0586807。
- MdDoc-0.3.9-Windows-x64.zip：c2cc40b12e73c8d191948551b46007314e374a19f1a12da2fc083e8d75525afd。

本机证据汇总：test-output/office-release-0.3.9-20261111/packaged-checks.json、final-integrity.json、final-smoke.json、visual-check/。实包复制报告：test-output/code-copy-small-1794384364898/report.json、test-output/code-copy-dense-1794384509610/report.json。独立源码审查没有剩余必须修复问题；提交及推送状态以 Git 记录为准。


## 0.3.10 文档与本地图片副本及提示块图片修复（2026-11-11）

记录环境：Office Windows x64、Electron 45.2.3，日期为 UTC+08:00 本地验证记录。源码基于 1a90001（0.3.9），不是跨电脑验收记录。

- 新增文件菜单和命令面板的“复制文档和图片”，创建独立新目录，仅带走引用图片并保持相对路径。原文档、未保存状态、选区/滚动和撤销记录保留。支持范围、大小上限、同名/缺图/链接/越界拒绝及失败残留说明见 README。
- 独立复核关闭目标父目录替换、大小写冲突及 HTML URL 空白三项边界发现。提示块独立 DOMPurify 实例只保留当前文档的 IMG/src 图片能力，不放宽全局 CSP、URI、IPC 或网络策略。0.3.9 实际 EXE 已复现原有提示块图片 src 被误删，0.3.10 两图真实解码及 12 个负向 URL 案例通过。
- `npm run build`、`npm test`、`npm run test:integration` 通过：217 项单测（含新增 16 项复制单测）及 16 项源码集成。
- `npm run pack` 通过。最终 EXE 的 15 组回归均退出 0：copy-document（12）、callout-images、callout-references（7）、integration（16）、tabs-undo（25）、performance-budget（12）、code-copy-small（12）、code-copy-dense（12）、code-boundary-small（8）、code-boundary-dense（8）、callout-editor（20）、layout（1）、search-history（4）、line-status（26）、help（1）。数字为各脚本记录的检查点，不把分组数当作单测数。
- 新复制实包 12 项覆盖最新未刷新内容、BOM/CRLF、取消/失败/重入、旧文档 ID、原文件字节、富文本/源码选区与历史、迁移后两类图片实际显示及命令面板 Enter。所有样例和运行 data 均隔离。
- 额外图片导出专项使用中文、空格、# 文件名，HTML 两处图片字节一致；PDF/PNG 两处双色图形和 DOCX 两处图片保留。已实际查看命令面板、复制结果、浅/深色界面、HTML、PNG、两页综合 PDF 及图片 PDF；DOCX 经已安装 LibreOffice 渲染并目检，不等于 Microsoft Word 各版本排版验收。公式与 Mermaid 在 Word 中仍保留源码。
- 最终 ASAR 中 456 个源码/资源文件逐字节匹配，367 个依赖文件按准确包名/版本映射后核对（打包器会重排 entities 依赖目录）。ZIP 的 76 个运行文件 CRC 及字节与完整便携目录一致，不含 data。htmlparser2 12.0.0 的 ESM 依赖在真实包中加载与复制通过；现有 308 项锁定包版本/完整性/来源未变，生产依赖 audit 为 0。
- 打包前本轮快照及全部测试后，原有 75 个 data 文件数量和 SHA-256 全部一致；旧构建按既有流程进入回收站，dist 仅留最新构建。原有 5 个未跟踪 benchmark 工具哈希不变，没有清理或提交。

交付：`dist/win-unpacked/MdDoc.exe`；`dist/MdDoc-0.3.10-Windows-x64.zip`（160113723 字节）。完整运行目录随 Git 跟踪，ZIP 留在本地。

- EXE SHA-256：`04ed15b76fc442ea6849b17d3c7707a20669ec36b8b18e43b9bcff34c76a3d34`
- app.asar SHA-256：`abe729fb51d4922c850b02d03a28b4b2f5f584f16fbff46efc61b8e9cbe83b70`
- ZIP SHA-256：`7af24f058e5e29587435157da6a8f42d2a60fb5b461d3f84cf2da2a6adfc9155`

证据目录：`test-output/office-release-0.3.10-20261111`，重点为 `source-unit.log`、`source-integration.log`、`packaged-checks.json`、`final-integrity.json`、`visual-gates.json`、`visual-inspection.json` 和 `image-exports-1794391259147/report.json`。开发过程失败报告保留，最终记录仅以重新执行通过的结果为准。

限制：原生目录/保存对话框被测试拦截，复制失败回滚使用隔离 quarantine，未实际验收系统回收站交互；普通路径 API 无法完全排除恶意并发 TOCTOU，进程异常退出可能留下部分副本。代码复制写入边界被拦截，未读取或改变 OS 剪贴板；系统中文 IME、真实剪贴板与完整可见跨模式/多标签 Undo 仍待人工协调。tabs-undo 的恢复后缀是源码测试 harness，CDP composition 不能当作 OS IME。性能预算通过不代表整体启动、自然内存或所有文档速度已改善；用户此前报告的 0.3.8 跨电脑通过不扩展为本版证明。


## 0.3.10 跨电脑交接与只读校验（2026-11-11）

记录日期为 Office UTC+08:00 本地检查日期。应用发布基线仍为 d333d744f3b79e7e35f36a3aebebd5867f67b649；本阶段只改交接文档与仓库外部校验工具，不改应用、依赖、版本或 dist，不重新打包。当前入口为 HANDOFF.md，旧 Home 交接保留历史，不能覆盖最新状态。

- 新增 scripts/verify-portable.ps1 与 portable-manifest.json：只读取固定0.3.10清单中的76个运行文件，无需Node/Git/网络，不启动程序、不递归扫描data或未知额外文件，不改执行策略。不代表签名验证、安全扫描或功能验收；普通启动不依赖此工具或PowerShell7。
- 清单76条路径与应用发布提交的Git文件集合一致，全部SHA-256匹配；EXE/ASAR锚定摘要保持上一节的值，dist相对发布提交无差异。
- 现有PowerShell7.6.9、LocalMachine RemoteSigned下实际校验76/76通过；隔离专项23/23通过，涵盖非仓库cwd、指定根目录、缺失/篡改、非法路径、重复大小写、清单错误、各层junction，以及data/额外文件跳过。
- 两脚本通过Windows PowerShell5.1及PowerShell7的语法解析；5.1实际-File执行因默认Restricted被阻止，未修改/绕过策略，未计为功能通过。此前中断专项目录保留，不计入成功轮次。
- 本轮 build、217项单测、16项隐藏隔离源码集成重新通过，git diff --check通过；没有重跑上一发布的完整15组实包或新增原生桌面验收。
- 交接文档区分程序、文档和data的迁移边界，提供快进拉取、可选核对、构建/测试接续及系统IME、真实剪贴板、完整可见Undo、原生目录/回收站的待验矩阵。未新增其他功能授权，未触碰真实data或原有5个未跟踪工具。

本机证据：test-output/handoff-check-9ce22ea72c5a42958300731ad51190bd/summary.txt；test-output/handoff-0.3.10-20261111/source-build.log、source-unit.log、source-integration.log。源码集成输出为test-output/integration-1794393710183。证据文件不随Git传输；已提交摘要及可重跑脚本供另一台电脑接续。


## 0.3.11 内容宽度与本机构建（2026-11-11，Office UTC+08:00）

本节属于 0.3.11，不把此前版本的通过项计入本轮。所有应用回归使用合成 Markdown、独立 MDDOC_TEST_DATA 和隐藏测试窗口，不读取或改写真实文档、剪贴板或 data。

### 表格宽度修复与源码验证

- 原因：任意采样单元格的内容评分超过 72，就绕过已有总宽度估算并令整表 width=100%。中等长度说明也会填满宽屏。现在所有普通纯文本表格使用有限的字体相对总宽度，并受正文可用宽度约束；原有列权重、32 行/64 列/256 字符采样上限、长词换行和媒体/复杂表格回退不变。Word 使用同一估算，不再用该阈值强制满页。
- 相同两列合成表（约 90 个英文说明字符），1967/2800px 窗口下，修复前宽度为 1604.34/2432px；修复后均为 687.59px。简短三列表保持 369px；密集四列表在两种窗口分别为 1604.34/1913.39px，在更窄窗口收缩换行。不是简单将所有表格限制到一个固定像素值。
- npm run build 通过；npm test 本轮先通过 231/231，构建脚本补充 3 项回归后，最终 234/234 通过（test-output/release-0.3.11-unit.txt）。首次过渡运行的 229 项有 2 项失败（版本已更新而升级记录未同步、分发测试仍要求跟踪 dist），修正升级记录和按源码分发需求更新覆盖后已全量重跑通过，不把首次失败计作通过。
- npm run test:compact-tables 通过 9 组：1967/2800/1320/1051/1049/900px、14/26px 字号、80/125/150/200% 缩放、宽幅/舒适、主题、BOM/CRLF 原字节、输入增宽与撤销还原、合并单元格与 65 列回退、媒体、HTML 390–1800px、PDF/PNG/DOCX 导出。新增每个普通表格的有限宽度上限检查与宽屏尺寸稳定检查。
- npm run test:tables 通过：多种 3/4/7 列、短数值/长说明、连续标识符、长表头、最后一列不裁切、保存和导出列比例一致。
- npm run test:integration 16 项通过；npm run test:layout 通过（大屏/1320/900px、字号、模式、干净状态与偏好持久化）；npm run test:performance-budget 12 项通过。
- 采样算法未新增几何读取、resize/scroll 钩子或依赖。局部 3 轮各 1000 次 layout 为 22.1/20.3/19.9ms，table.getBoundingClientRect 读取为 0。这只是表格布局诊断，不宣称整机速度、冷启动或内存改善。
- 已目检编辑器宽屏截图、原生 PNG 全图、PDF 分页，以及 Microsoft Word 隐藏实例打开合成 DOCX 后输出的 PDF。短表紧凑，中等说明在有限宽度换行，长文本和最终内容保留；Word 的字体/行高/分页不承诺与 HTML 完全一致。仅打开合成文档，Word 实例已关闭。

证据（本机忽略目录）：
- test-output/compact-tables-before-1794399611823/report.json
- test-output/compact-tables-after-1794399726645/（report.json、wide.png、tables.html/pdf/png/docx、Word 渲染 PDF）
- test-output/table-layout-1794399761275/
- test-output/integration-1794399825715/
- test-output/layout-1794399879490/
- test-output/performance-budget-1794399919772/report.json

媒体/公式表格仍保留原有可用宽度，超过 64 列或复杂合并表格仍交给原生自动布局。极端内容不保证最佳列比例。未新增系统 IME、真实剪贴板、原生目录选择、完整可见跨模式 Undo 或回收站人工验收；这些历史边界仍有效。

### 本机构建与最终实包

- 无 node_modules / dist 的隔离源码目录执行真实 build-update.bat，退出 0：npm ci 安装 314 包、build、该快照的 231 项单测、16 项隐藏集成、EXE 与 ZIP 生成均完成。使用官方依赖来源并复用了本机下载缓存，不代表无缓存或另一台电脑验收。证据：test-output/clean-build-final-1794399908898/build-transcript.txt。
- 后续补充的缺少 Node、锁文件不匹配、预存构建锁三项真实入口回归均退出 1；保护既有内容、不继续安装/打包。全量最终 234 项已通过。
- 根目录 npm run pack 退出 0。最终 0.3.11 运行包为 dist/win-unpacked/MdDoc.exe；ZIP 为 dist/MdDoc-0.3.11-Windows-x64.zip，160114707 字节。应用包源码/README/CHANGELOG/package 在该次打包前冻结；后续仅补充外部验证记录。
- 最终 EXE 设置 MDDOC_EXECUTABLE 后重新通过 6 组：test:compact-tables、test:tables、test:layout、test:integration（16 项）、test:performance-budget（12 项，确认 packaged=true/version=0.3.11）、test:help。总日志 test-output/release-0.3.11-table-app.txt。
- 本次实包的代表性编辑器截图、PNG、两页 PDF 和 Microsoft Word 渲染已实际目检；有限宽度、完整末行与长内容换行符合预期。Word 仅用隐藏独立实例打开合成导出文档，完成后关闭，没有读写系统剪贴板。实包导出证据：test-output/compact-tables-after-1794400382218/。
- 运行目录与 ZIP 的 76/76 文件逐字节一致，ZIP 不包含 data；ASAR 内 456 个已打包源码/资源逐字节匹配工作树，另有 39 个必需关键文件匹配检查；原 75 个 data 文件数量和哈希全部保持。完整性报告 test-output/release-0.3.11-full-integrity.json 与 release-integrity-0.3.11.json。
- 打包拒绝运行中程序的测试退出 1，原运行文件保持，使用独立测试数据。报告 test-output/release-0.3.11-running-check.json。4 个替换阶段失败回滚、额外文件保护、路径边界、首次 Git 源码迁移和锁保护由单测覆盖；不把注入的失败等同系统崩溃/断电恢复验收。
- 完整性辅助脚本前两次遇到 Windows ASAR 路径格式及默认 d.ts 排除差异；按当前 ASAR API 和实际包清单校正后重新通过，应用包未因此改动，先前尝试不计为通过。

最终摘要：
- EXE SHA-256：35036c14c336fd600f5c98c669dd8752974e3e4ec104541a6593282c9434e160
- ASAR SHA-256：e63f7debbb44b90e0b57c5d0986b7b7d48a90d191d6410bdcff69c0045b2a9c3
- ZIP SHA-256：7ea21a55401bd4e8f19987605e738db90ad848089d75e57d3bb1558d29260acb

本版改为只跟踪源码；产物及本机证据不随 Git 同步。首次从旧版拉取会删除旧受跟踪运行文件，必须先在仓库外备份完整 dist。完成拉取后运行 build-update.bat 生成本机包，再运行启动入口。旧 0.3.10 固定清单仅用于历史包，不能核验此版本或任意本机构建。

### 0.3.11 构建脚本补丁：Electron 下载代理（2026-11-11）

用户在 Home 报告 npm ci 成功后，Electron 下载出现 fetch failed。Home 当时连接状态为 offline，连接尝试也返回 offline，因此没有读取 Home 的代理配置、核定其具体网络原因或完成 Home 实测。

Office 上另做了可复现对照：Windows 用户已持久配置 HTTP_PROXY / HTTPS_PROXY；普通 Node fetch 直连 github.com:443 发生连接超时，显式采用同一已有用户代理后，官方 ZIP 请求返回 200。此前验证可复用缓存，未覆盖此首次下载问题。npm 的代理处理和 Electron 45 的独立下载不是同一过程，不能用 npm ci 成功推断 GitHub 可达。

- 构建现在显式运行 scripts/prepare-electron.js，沿用已有环境或 npm HTTP(S) 代理与 noproxy，启用 Electron 下载器的代理支持；不硬编码代理端口，不改系统代理、执行策略、证书或 TLS。
- 保留官方 GitHub 来源和锁定 Electron 包随附的 SHA256 校验，优先复用已校验缓存。连接超时/瞬时服务错误最多尝试三次；证书、403访问拒绝及校验错误不重试。错误输出保留 cause/code，并去掉 URL 凭据与查询字符串。
- npm ci 显式包含已锁定的 optional 依赖，使现有可选代理客户端可用；没有新增依赖或修改依赖版本。应用代码和版本仍为0.3.11。
- 下载/构建专项24/24通过，完整单测245/245通过，含实际失败入口退出1、旧runtime/data不变、代理优先级、无代理直连、有限重试、凭据隐藏、证书/拒绝/哈希错误停止。
- Office 在无node_modules、无dist、全新空Electron缓存的隔离源码目录运行真实BAT，退出0。实际通过已有用户代理重新下载官方ZIP（158182975字节），SHA256为489cd061908e697394b004298bf5ffd345c935d10e8ca197ba819f019ab2dec0，随后build、245单测、16隐藏集成和便携EXE/ZIP生成全部完成。npm及electron-builder其他缓存仍可复用，不宣称完全无缓存机器验收。
- 根目录原EXE/ASAR保持上节摘要，75个data文件原哈希保持，未把隔离测试生成包替换进用户正在使用的dist。

证据：test-output/electron-bootstrap-unit.txt、test-output/electron-bootstrap-clean-build.json、test-output/proxy-build-1794402670354/build-transcript.txt。Home仍待重新拉取并运行或在线接入验证；若Home没有可用HTTP(S)代理且GitHub直连不通，仍需解决那台电脑的网络，不将Office通过记作Home通过。

### 0.3.11 构建脚本补丁：交互终端打包诊断（2026-11-11）

Home 随后接入并完成只读核对：失败暂存目录仅包含 win-unpacked、当前版本 ZIP、builder-debug.yml 与 builder-effective-config.yaml。后者内容指向本次唯一暂存目录，确属 electron-builder 正常输出。上游仅在非 CI 且 stdout.isTTY 时写入该文件；此前重定向日志的构建未覆盖该条件。Home 的 Electron 下载已成功，不能把 Office 的直连超时当作 Home 首次失败根因。

- 打包现在只允许这个已知普通诊断文件留在暂存，不把它发布到 dist 或 ZIP；没有删除失败现场。其他未知文件仍停止更新并报告具体名称，诊断目录或链接仍拒绝。
- 新增5个专项：正常诊断保留、未知文件保留、目录拒绝、不同版本 ZIP 拒绝、链接及目标不变。pack/下载/更新合计32项通过。
- Home 当前工作树干净并位于原0.3.11提交；原dist已无EXE，现存77个data文件与另一个构建文件已保存逐项哈希。暂存完整EXE与ZIP仍保留。接入后的实际完整BAT验收另行补充，不将此前Office结果当作Home结果。
- 两项脚本修复合并后完整单测250/250通过，无跳过；日志test-output/electron-pack-fix-unit.txt。

#### Home 实际交互终端验收（2026-11-11）

- Home 干净工作树快进拉取2491544，在Node24.16.0/npm11.13.0下直接运行build-update.bat --no-pause；stdout.isTTY=true，CI=false，没有重定向导致打包条件改变。
- 未删除现有Electron或其他全局缓存，也未改代理。Electron准备校验通过；npm ci安装314包，build、250/250单测、16项隐藏集成、便携EXE与ZIP全部完成，BAT退出0。
- 本次真实生成builder-effective-config.yaml并成功更新，诊断仍留在本次stage，不进入dist或ZIP。旧失败暂存的四项内容全部保留，其诊断SHA256与事前一致。
- 构建完成后即时校验，事前77个data文件逐项SHA256全部不变；ZIP内76个运行文件逐字节匹配新便携目录，不含data或诊断文件。旧运行目录正常进入回收站，暂存的previous-release为空。
- 新EXE使用独立测试data隐藏启动，标题MdDoc、版本0.3.11、appReady=true、页面错误0，完成后关闭；另读取应用实际userData/sessionData确认指向独立测试目录，该次启动前后77个个人data文件变化为0。构建保留结论限于即时快照，不代表后续运行期文件永不变化。
- Home包ZIP为160115522字节，SHA256 d75e01abc3e22394d2b195423a5fd91aee9158fb1122d3ce26dec717ae00a6d3；ASAR SHA256 05e07bbf3c73999990f3f8f45a45754d4aa611f8146e9d8eb6fa8c6a6a342466。不同电脑构建的ZIP不保证二进制逐字节可复现，依赖安装仍按锁文件固定。

Home本地证据：test-output/home-build-fix-integrity.json、home-packaged-smoke.json、home-terminal-build-observed.txt（工具终端摘要，部分单测明细截断）；集成结果目录integration-1794404533273。这些本地产物与私人哈希快照不随Git上传。
#### Office 全冷缓存与交互终端补测（2026-11-11）

以2491544的334个受跟踪源码文件建立新的隔离目录，开始时node_modules和dist不存在；npm、Electron、electron-builder三个独立缓存目录均为空。只为该测试子进程指定这些缓存路径，沿用Office已有用户代理，不删除/修改全局缓存、原dist或data。

- stdout/stdin/stderr均为真实TTY，CI=false；完整BAT耗时约6分19秒，退出0，250/250单测和16/16隐藏集成全部通过。
- 官方Electron ZIP实际重新下载并通过锁定校验；测试后npm缓存608个文件、Electron缓存1个官方ZIP、builder缓存7个文件。
- 真实TTY下产生builder-effective-config.yaml（1329字节），成功打包后仅留在独立stage；dist与ZIP都不含该诊断。ZIP全部76个文件逐项SHA256匹配76个运行文件。
- 隔离测试ZIP为160115576字节，SHA256 fccd075bfbbf169be12d947842c97add66a70c83b0a8953031272167b3205210；ASAR SHA256 0c7baadd1bb2a5b5a4b918675f8fd237f89689ab1ac52d1c30b2eb836620df1e。未将测试产物替换进Office原dist。

Office本地证据：test-output/cold-tty-2491544-1794404679633/verification.json、zip-entry-hashes.json。该测试覆盖本次空依赖/空缓存与交互终端条件，不承诺任何网络、权限或系统环境下都能成功；失败仍应保留旧程序并报告具体原因。

## 0.3.11 Home 性能基线与原生补验（2026-11-11）

本节明确针对既有Home 0.3.11实包，ASAR为05e07bbf3c73999990f3f8f45a45754d4aa611f8146e9d8eb6fa8c6a6a342466；不能替代随后修复版本的实包验证。全部文档为合成夹具，实际userData/sessionData核对为独立测试目录，未打开用户文档。

性能基线已完成四档各三个有效样本，匿名数据为benchmarks/2026-11-11-home-0.3.11-baseline.json，完整口径、排除样本、握手失败和源码布局归因见PERFORMANCE.md。它是暖系统缓存、隐藏窗口、新进程/profile测量，不是冷磁盘启动或物理输入延迟证明，不宣称整体性能已提升。

真实系统通过项：
- 源码模式逐键ni，观察系统候选窗，数字2提交“尼”；逐键hao出现候选后Escape取消，正文无hao残留。
- 普通代码块及提示块鼠标复制到系统剪贴板，中文、emoji、特殊字符、内部及尾部空行完整；Windows将LF表示成CRLF，按换行语义一致，不宣称字节LF不变。
- 非IME合成编辑B_EDIT，跨标签保留dirty，源码Ctrl+Z回空且clean，即时Ctrl+Y恢复B_EDIT与dirty。
- 源码选区跨标签往返可见保持；关闭dirty标签的原生提示取消、原生保存框取消均保留正文与dirty。

真实失败项：源码候选提交“尼”后，第二次hao组合取消，切即时模式Ctrl+Z会恢复“尼hao”，Ctrl+Y回“尼”。这是实际系统输入发现的历史边界故障，不因隐藏composition测试曾通过而忽略；修复与新版复验另行记录。

最初一次数字选词操作中断后，只读恢复草稿含“尼”，当时没有提交后可见证据，未计完整通过；后续完整重新执行才得到上述通过结论。测试结束仅关闭自建窗口，两个隔离测试阶段的文档原文件均未被改写，剪贴板留下合成文本，未改系统输入法设置。

待验仍包括代码复制键盘激活/失败反馈、完整长文滚动矩阵、成功保存、原生目录选择与真实回收站回滚。不可将以上子路径写成所有原生场景通过。

本机证据：test-output/native-system-1794409910021/resume/report.json、clipboard/report.json及对应截图/可访问性记录；旧部分中断报告保留。原始报告不随Git上传。

## 0.3.12 Home 修复与阶段验收（2026-11-11至12）

日期为Home UTC+08:00的实际开发/验证记录，跨午夜完成；CHANGELOG中的11日是记录开始日期。应用依赖版本未变，Git仍只跟踪源码和构建/测试脚本，不提交dist或私人数据。

修复范围：
- 固定SHA的Lute构建适配对无冒号节点只扫描一次，保持www和含冒号原路径，原removeWbr修复继续有效。原版输出等价、Unicode/控制字符、富文本往返和确定性扫描专项10项通过；故障复现和限制见PERFORMANCE.md。
- IME组合期间不捕获临时拼音，按任务级收束记录最终正文；普通后续字符和下一次组合保持各自历史。已提交文字及时进入恢复快照，owner/revision阻止异步串写。先处理组合再锁编辑区，取消/失败后保留方向选区和编辑视图。
- 实测Chromium的capture微任务早于Vditor target handler，因此没有以微任务假定DOM已完成。即时模式活跃候选不能被安全结束时直接拒绝保存/切换等操作，不blur、不重写contenteditable；用户完成或取消后重试。
- 第一候选包真实鼠标Save把候选拼音hao保存，隐藏Chromium随后复现了mousedown默认失焦先触发compositionend的路径，最终代码增加capture阶段控件指针保护。该保护只适用于应用仍持有活跃组合时，正文操作、源码模式和已完成组合不受拦截；不能由隐藏测试推定系统候选始终可保留。

最终源码回归：build、276/276完整单测（无跳过），以及21组Electron相关gates全部退出0。覆盖composition、integration、tabs-undo、performance-budget、长段导出、图表状态/插入、lazy-mermaid、紧凑表格/列宽、大图片导出、callout及其编辑/图片、代码复制小/密集、文档图片复制、布局/viewport恢复、搜索历史、帮助。

扩展composition机制回归23项，包括下一任务最终DOM、紧随普通字符独立Undo、连续组合、长组合前已提交文字恢复、rich安全拒绝、完成后保存/关闭取消、方向选区/滚动、change拒绝后继续输入。新增真实Chromium指针覆盖保存、模式、新建、关闭、另一标签、插图、导出、最近文件和重挂后的Vditor工具栏，断言候选、焦点、标签及磁盘不变，提交/取消后操作恢复。这是隐藏Chromium/CDP测试，不是系统IME证明。

最终便携构建与基础完整性：
- npm run pack成功；实际启动0.3.12、isPackaged=true，实际加载dist中的app.asar，测试profile独立。
- ASAR内456个源码/资源逐字节匹配冻结工作树；ZIP全部76个运行文件与目录SHA256一致，不含data。
- 本轮打包前后77个私人data文件内容哈希一致，非data额外文件为0，另核对8个仓库根常规文件。此结论仅对应即时快照，不保证用户后续运行后内容不变化。
- EXE：dist/win-unpacked/MdDoc.exe，SHA256 fc3c01a4c4eceb353162c7696e350b9b92c05a791072af528476f1ce93ddef92。
- ASAR SHA256：e66478293a9a815b4ca08b71052080e32883380f989dee442804d54994fafd27。
- ZIP：dist/MdDoc-0.3.12-Windows-x64.zip，160117955字节，SHA256 f7c799b3c8a1a191c979fa1101389c495a2d7bfe4411c5521ce13c32e8e2dc21。

第一候选包原生证据保留于test-output/native-final-0312-1794414315192/report.json：源码ni选词提交后hao取消、跨模式Undo/Redo不再带回hao；rich真实选词/取消、跨模式及标签历史、普通和提示块系统复制、标题栏X活跃候选保护均通过。普通/提示块复制按Windows CRLF规范化核对。标题栏X测试中候选保持、窗口未关闭，Escape后正文空且clean。该包鼠标Save失败如上，不能用其他通过项覆盖，也不挪用为重打包后的全部原生验收。

最终EXE指向的21组回归全部退出0，composition为23项。所有第一实例都走MDDOC_EXECUTABLE；tabs-undo末尾“恢复全部dirty标签、关闭clean标签”两项使用生成的源码recover.cjs harness，明确不算纯实包覆盖。布局的旧版对照有意使用0.3.11，最终包布局和偏好持久化均使用新EXE。代码复制/提示块编辑的隐藏harness不能冒充系统剪贴板。

本轮新导出的两张代表性PNG、两份各两页PDF，以及两份DOCX经隐藏Word渲染的一页结果均逐页目检；HTML实际内容与几何验证通过。178页大PDF使用完整token提取核对，不声称178页逐页目检。Word公式和Mermaid仍是可编辑源码，不是原生公式/图形。2026-11-11 17:05:44 UTC再次校验包、ZIP及77个data保持一致，全部自建Electron和Word进程退出。

最终代码的真实系统跟踪又明确了更早的边界（test-output/native-pointer-trace/events.jsonl）：compositionend(data=hao)发生时document.hasFocus=true、activeElement仍为PRE，约6ms后才收到保存pointerdown，随后才有mousedown、blur/focusout、按钮focus和click。此前没有window blur/focus；renderer与ASAR逐字节一致，排除旧代码。当前证据不能区分Windows IME原生鼠标行为与CUA自动激活影响，也不证明普通物理鼠标在所有系统上一致。

此时应用收到的是平台已提交的正文，不是尚未完成或已取消的组合。没有按拼音内容或时间阈值猜取消、回滚文本，也没有吞掉下一次正常保存。README明确建议先数字/空格选词或Escape取消，再点击保存。native-pointer-final中最初按“候选必须保持”预期失败的报告保留；它不能被改写成通过，也不能将平台先提交误说成Escape取消历史回归。当前ASAR的4项真实系统收尾已通过：rich数字2明确选词后保存；ni候选Escape取消后保存且磁盘无ni；rich取消后切源码Undo/Redo只撤回/恢复已提交汉字；原始源码ni选词、hao取消后切rich Undo回已保存基线且clean，Redo只恢复已提交汉字且dirty，不带回hao。报告为test-output/native-pointer-trace/report.json，实际profile/session均独立，合成最后草稿选择不保存，测试窗口及进程退出。真实活跃候选中鼠标切模式/标签保护未完成，不声称通过；标题栏、复制和其他原生路径沿用上文各自明确的包与测试边界。最终12个性能样本连续完成，四档各三次，无失败/重试/剔除，隔离profile和正常退出均通过；完整口径、较慢密集场景与不能推定因果的限制见PERFORMANCE.md。

本机证据：最终源码、打包和后续实包回归在test-output/release-0.3.12-pointer-final/；上一候选的release-0.3.12-final/及失败的原生报告完整保留。原始测试路径、私人快照和本地产物不随Git上传。

最终说明修订后又安全重打包：76个运行文件中仅README.md变化，其余75个（包括EXE与ASAR）字节完全不变。完整单测276/276、最终EXE的composition23项、integration与help再次通过。此前21组及4项原生收尾针对的EXE/ASAR与最终包相同，不把未执行的额外场景推定为通过。README-only证据为test-output/release-0.3.12-readme-final，包含runtime-difference.json、验收日志和integrity.json。性能完成后17:21:43 UTC再次核对456包内源码/资源、全部76 ZIP文件及77data均保持，ZIP不含data。

## 0.3.13 Home 普通冒号长段阶段验收（2026-11-12）

日期为Home UTC+08:00实际记录日期。本轮以c271394的0.3.12为基线，只改固定SHA Lute构建适配、相关专项和导出回归，依赖/renderer/安全边界不变；版本及公开说明同步0.3.13。密集首编的受控A/B与含冒号诊断分别记录在PERFORMANCE.md及两个匿名benchmarks JSON，不把不同时间的数字写成确定性整版提速。

正式补丁与独立审过的v2生成Lute逐字节一致（445a262e2a4cdd51f032e8dbf502aee7a7f00b74bee53f02c1c22d82b2c22abb）。原上游SHA、唯一替换锚点和removeWbr适配保留。15项Lute专项覆盖实际生产缓存片段的边界、回退、失效新增/删除、负对照、真实解析oracle、HTML/IR往返与UTF-8扫描计数。修正了旧插桩探测和计数口径，未删原语义覆盖。复杂度只限定普通连续查询，URL密集/custom scheme残留明确保留。

统一源码build、281/281单测（零失败/跳过）和全部21组源码gates通过。13场景长段导出包括同SHA的65532字节、5461token尾冒号HTML，核对完整正文含冒号、current/flush与prepare顺序、stage清理、dirty和源文件不变、实际profile/session隔离及正常退出。源码单轮979/1279ms等记录见PERFORMANCE，不能替代最终EXE。composition仍为23项机制回归，不冒充新一轮OS IME验收。

安全pack退出0，打包前重新记录全部data及额外文件快照，未沿用0.3.12私有快照。基础完整性通过：
- ASAR完整824文件逐项核对：456源码/资源、367依赖、1主元数据。依赖按精确包名/版本定位，并按构建器实际元数据变换后严格比较字节。新增检查最初把依赖package.json当原始字节比较而失败，诊断与修正规则保留，不把该假设失败隐瞒为首次通过；未改产品输出或依赖。
- ZIP全部76个运行文件与目录匹配，不含data；77个data文件即时哈希不变，非data额外文件为0，另核对8个仓库根常规文件。该数量不代表8个dist个人文件，也不保证用户日后运行后的数据永不改变。
- EXE：dist/win-unpacked/MdDoc.exe，SHA256 62a2b5f9f2ae4c22fc47f32ba17224d12f5f1720824fe4c9f2898e6b8820da4a。
- ASAR SHA256：7b031b23ffb801e70adb4643db90cc39582197353b07ab3b6730787955c4adc4。
- ZIP：dist/MdDoc-0.3.13-Windows-x64.zip，160118472字节，SHA256 fba5a6a74411687c063e0f81d051558708d83e5983e3c427d4e593696617641a。

最终EXE 21/21组全部退出0。实包阶段37次启动中36次确认实际0.3.13与最终ASAR，另一次为tabs-undo的recover.cjs源码harness，其最后两项恢复检查不算纯实包。layout源码阶段before为0.3.12、after为新源码；打包后before/after/persistence均为0.3.13，不冒称旧版A/B。长段13场景全过，两次超高PNG按16000px上限拒绝并清理/重试成功；固定冒号HTML954ms/Md2HTML19.1ms，仅单轮功能结果。

此次新导出三PNG、两份PDF全部四页、两份DOCX经隐藏只读Word各一页渲染均已目检；HTML表格390–1800px几何和全文通过。表格PNG右侧可见滚动条但内容未截断，记录为视觉边界。Word公式/Mermaid仍是源码；178/198页压力PDF仅全文token核对，不称逐页目检。

最终12性能样本四档各三次全部完成，零失败/重试/剔除、实际隔离和正常退出通过，详细口径见PERFORMANCE.md。性能后2026-11-11 18:43:23 UTC再次只读复核全部824 ASAR文件、76 ZIP文件及77个data保持，ZIP不含data。真实IME/剪贴板等原生范围仍以0.3.12对应证据为准，本轮没有把隐藏机制或版本变化扩写成所有原生场景通过。

本机证据为test-output/release-0.3.13-final，原始私有快照和绝对路径报告不随Git提交。Git仍只同步源码，便携包和data仅保留本地。

## 0.3.14 Home 网址前缀阶段验收（2026-11-12）

日期为Home UTC+08:00实际记录日期。基线为7cd8f037的0.3.13。本轮只改固定SHA Lute适配、新专项测试/URL导出门禁和相关版本文档，不改依赖、renderer、IME处理或安全边界。生成Lute SHA256为c1c28db4ca90af637e20f3a06323a8aeb1f2f3825bd60a9cebf69c51f81d95db，与已独立审查的冻结候选逐字节一致。原始SHA拒绝与四个自动链接唯一锚点均保留。算法收益、负样本和复杂度边界见PERFORMANCE.md及匿名完整诊断JSON。

新增8项生产片段单测，加原15项Lute专项共同覆盖：真实GopherJS helper和整个scheme分支17,472状态、10,280次非法早拒绝、非零offset、短尾、31/32/33边界、回退/过期提示、别名变更、五类URL重置、实际数组读取计数和故意坏变体负对照。正式1809组HTML/IR/直接IR→Markdown等价和150,060次fresh-byte查询oracle通过；81,544次过期hint注入发生于HTML/IR解析，IR→Markdown实际进入hint路径次数为0，不能称其往返路径也被注入覆盖。独立review另直接核对生成物、测试生产片段、锁定0.3.13导出oracle及完整样本保留。

首次新单测因观测表达式锚点不唯一失败，修成生产唯一长锚点后通过，原日志保留；没有改产品逻辑或放宽断言掩盖失败。首次统一源码轮中integration的16项产品断言完成后，临时启动审计在关闭后读取已释放的Playwright对象，导致整组退出1；仅修临时审计保存启动时child句柄，保留首轮记录并完整重跑。最终source-rerun1记录build、289/289单测和22/22源码组全部退出0，冻结源码/测试/打包文档及生成资源匹配。

新增test:scheme-url-export保留原13个长段场景之外的六类HTML场景。每个新进程检查实际profile/session隔离和hidden身份，核对锁定0.3.13参考经现有sanitizer后的完整可见文本、有序链接文本/href、current/flush/prepare顺序、原始字节、dirty、保存与清理。源码六场景全部通过并正常退出。源码与最终实包身份必须分开确认，测试脚本记录的EXE/ASAR哈希仍须由阶段验收与最终包交叉比对。

最终便携验收通过：22/22 EXE指向组，43次启动中42次真实0.3.14且EXE/ASAR哈希逐次匹配，1次tabs-undo recover.cjs为源码harness；37次app.close与6次测试既有app.exit均exitCode0，无强杀。源码layout为旧0.3.13→新源码，pack后layout均0.3.14，不冒称旧新版A/B。原13长段场景及新6网址场景通过，PNG超高拒绝和清理/重试保留。

安全pack及完整性核对：824个ASAR文件（456源码/资源、367依赖、1主元数据），依赖用安装的createTransformer及精确包身份比对；ZIP76个运行文件逐字节匹配且不含data。即时77个data、8个普通根文件保持，非data额外文件为0，结论只针对本轮快照。旧包按官方流程进入回收站。

- EXE：dist/win-unpacked/MdDoc.exe，249836032字节，SHA256 c42c420d28251984d49c9eaca740e8c1b71d7e643844d7b2dbcd33a660aed4ad。
- ASAR：26376102字节，SHA256 fe7bbe4eb666d79cd22074c310b72c3029431d43e0c8f58d929af8e6e20c4fb2。
- ZIP：dist/MdDoc-0.3.14-Windows-x64.zip，160119062字节，SHA256 a96eba809831ea804d343ab8cd7f70f601e2ee389e7d4d286558e3ff7cd53029。

实际目检2份HTML、3张PNG、两份各2页PDF、两份各1页隐藏只读Word渲染及最终1320px界面，未见正文裁切。表格PNG右侧滚动条、Word图表/公式源码边界保留；178/198页压力PDF仅全文token顺序检查。本轮无新原生IME/剪贴板验收，不扩大0.3.12既有实测范围。

额外QA辅助问题也保留：临时汇总脚本检查时发现exports变量重名，修正后才执行；HTML图像辅助断言最初误计3个display:none复制图标空SVG，与旧0.3.13相同，精确分类后4个可见正文图片均正常。Word渲染后首次退出快照有短暂异步残留，随后自然退出，无强杀或重渲染、输入DOCX不变。这些未改变产品或原22组断言。

最终12性能样本全部正常完成，数据与限制见PERFORMANCE.md。本机证据test-output/release-0.3.14-final中的source-rerun1-gates.json、packaged-gates.json、launch-summary.json、export-summary.json、visual-inspection.json及integrity-final.json；首轮失败记录仍保留。最终URL原始报告为test-output/scheme-url-exports-SZ47VV/report.json，性能为test-output/performance-baseline-1794428814211/report.json。原始报告/私有快照/dist均不随Git提交。

性能完成后的完整性复核初次因新增事先计划的匿名baseline JSON超出冻结集合而失败，差异仅该文件；保留原检查器和失败日志，以独立post-measurement manifest核对准确新增路径/SHA，原220项冻结文件及两个快照均原样保留。随后824 ASAR、76 ZIP、77 data与8普通根文件再次通过，EXE/ASAR/ZIP哈希未变，MdDoc/Electron/Word无残留。没有重新构建或重跑已通过的产品门禁。

## 0.3.15 Home 打开快捷键阶段验收（2026-11-12）

本阶段基于003a39f8的0.3.14。系统级自动输入复核发现Ctrl+O冲突：BODY与源码TEXTAREA焦点会发送open命令并出现原生文件框；即时渲染PRE正文和真实Tab到达的复制SPAN却触发有序列表，正文变更、dirty与Undo增加，未发送open。失败路径可信Ctrl+o的capture未阻止、bubble已defaultPrevented，排除误投焦点；CUA输入code为空，不外推全部物理键盘/平台。两实例内合成改动均Undo恢复并正常退出，77个data和3个合成源文件哈希保持。

同轮0.3.14的普通/提示块Tab聚焦后Enter与Space四项系统剪贴板复制通过，仅做Windows CRLF→LF规范化后逐字一致；正文、dirty、history、方向选区和滚动不变。长代码/多标签和原生文档图片复制在发现快捷键问题后暂停，不能记为通过。原始证据test-output/native-copy-0314-20261112/report.json及shortcut-trace。

最小修复只在renderer的ordered-list工具栏配置增加hotkey空字符串，按Vditor官方合并规则覆盖默认⌘O；保留有序列表prefix、图标、按钮和Markdown语法，原生菜单及既有command/run/flush路径不变。无vendor、依赖、全局键盘截获、IME/焦点策略或安全修改。冻结renderer SHA256为ffd3f69d22766d216c40ad5d121987d4985651a906025b652bfe1610690095c2。

新增test:open-shortcut专项直接检查实际merged配置、tooltip、12个clean/dirty焦点按键场景、生产菜单链的打开/取消/锁/第二文档、列表按钮与手写Markdown、Undo/Redo、CtrlAltO和组合输入保护。Playwright Ctrl+O只到renderer，不产生原生菜单；菜单callback单独计数，不冒充OS快捷键。立即列表→Open取消/Save前断言input尚未回调，再检查flush恰好一条历史、完整undoDelay后无重复、菜单Undo/Redo与保存字节。既有run保护在立即操作后可能留下BODY焦点；CDP Ctrl+Z不走原生菜单，独立probe确认菜单Undo可准确回原文，未为测试改产品焦点策略。

专项最终源报告test-output/open-shortcut-1794431633047/report.json，11组全部通过；总报告test-output/open-shortcut-source-0315/summary.json。前两次专项失败（过早读取异步history、BODY焦点下误用CDP菜单键）与一次探针初始化失败保留。先前0.3.14时点的build/unit不算最终版本；0.3.15重新build和289单测、integration16/composition23/tabs25/copy12/dense12/performance-budget12通过。正式独立review通过；其后仅对gate的报告写入加try/finally，注入写失败确认仍清理自有窗口并抛出错误，未改断言或renderer。最终gate SHA256为e4cc8a7acfba0bab95791096470aa379f5b4c661d8c97e1f2e2f2a4eb76d7e0e。完整冻结门禁、最终包及原生系统结果须以本节后续记录为准。

最终冻结门禁与便携QA：build、289/289单测、23/23源码组及23/23 EXE指向组全部通过，正式矩阵未失败或重跑。44次启动中43次真实0.3.15逐次核对EXE/ASAR，1次tabs-undo源码recover harness的末两恢复子项仍单列；38次app.close、6次既有app.exit均exit0。专项两阶段各11项/12焦点通过，实际ASAR renderer另与冻结源码逐字节匹配，不只依据gate读取的工作区hash。

安全pack后完整824 ASAR（456源码/367依赖/1元数据）、76 ZIP运行文件、即时77 data与8普通根文件核对通过，非data额外文件0，ZIP无data，原222 authored与570生成资源冻结保持。使用已安装builder精确transform比对元数据。额外快捷键汇总辅助初次以正斜杠传给Windows ASAR API而失败，保留helper-path-incident及原脚本，修辅助路径后通过，未改产品或重跑正式矩阵。

- EXE：dist/win-unpacked/MdDoc.exe，249836032字节，SHA256 07394277712cef680e29a6b0a98f2c35ee5f3b1d7f3d33bf8e02f167660fccab。
- ASAR：26376822字节，SHA256 6429baf057631230f383949bc17906a8fd28b9f16ebc2d9726bd6437f9d1f3e6。
- ZIP：dist/MdDoc-0.3.15-Windows-x64.zip，160119332字节，SHA256 32b1f05deb21e298179577917f0231ec3fe67ba0b00493c4076fce0c06977c52。

代表性2HTML、3PNG、两PDF全部4页、两份隐藏只读Word全部2页及最终1320px界面已实际目检，无正文裁切。Word自然退出、DOCX输入不变。表格PNG滚动条、Word公式/Mermaid仍源码、178/198页压力PDF仅全文token等边界不变。源码layout旧0.3.14→新源码，pack后全为新包，不称旧新版实包A/B。

最终EXE系统级复验完成：BODY、rich PRE、普通copy SPAN、提示块copy SPAN、source TEXTAREA五类焦点的CUA Ctrl+O各发送一次main open并出现一次原生打开框，取消保持各用例正文/dirty/history。普通/提示块Tab→Enter/Space四项系统clipboard逐字CRLF归一化一致，保持各用例选区/历史/滚动与SPAN焦点。真实文件框选第二合成文档，第一未保存草稿与两标签独立Undo/Redo保持；两份原始文件均未保存改动。

真实列表click后81ms发送Ctrl+O，727ms后才进入观察到的Vditor input回调；Open先flush出一次历史，回调入/出仍一条，无重复。取消自身恢复PRE；再真实点击空白标题获得BODY，Ctrl+Z经Chromium可信beforeinput historyUndo到source TEXTAREA及应用history守卫恢复原文，没有main undo发送。BODY Ctrl+Shift+Z则main redo一次重做列表，最后Undo恢复clean。上述时序仅这次实测，不保证所有机器固定延迟。

原生证据test-output/native-open-0315-20261112-rerun1/REPORT.md、report.json及summarize.cjs；原生对话框目检来自CUA截图记录，落盘PNG仅renderer截图。首次启动因Electron45已移除旧clipboard API失败，发生于任何UI输入前；原profile保留，修辅助脚本后全新rerun1。误投PRE的Enter、模式切换后坐标暂过期选中CODE、未绑定的BODY CtrlY试次均保留并排除，不混算有效用例；误插段落用真实Undo恢复且留下redo记录，因此不宣称整场session没有额外历史。CUA可信键code为空，不外推全部人手物理键盘或IME。

22:07:16 UTC以原生AltF4正常退出、helper exit0，无MdDoc/Electron/Word残留；77data与2合成源hash保持，EXE/ASAR/renderer匹配冻结值。原剪贴板仅在内存保护，并在确认仍为合成payload后恢复Electron暴露格式，未打印或持久化原内容，不承诺未暴露OS私有格式无损。原生文档图片复制、原生目录冲突/回滚、长代码和更广IME仍未验。

最后12性能样本四档各三次全部正常完成，无失败/重试/剔除，见benchmarks/2026-11-12-home-0.3.15-baseline.json及PERFORMANCE.md。启动比上版跨时段样本偏慢，未作受控归因，也不宣称整版性能不变或改善。完整本机QA证据test-output/release-0.3.15-final，性能原始test-output/performance-baseline-1794434952568/report.json；原始私有快照、测试输出和dist不提交Git。

22:12:50 UTC后测量完整复核通过：独立post-measurement manifest只接受新增匿名baseline的准确路径/SHA，原222 authored与570 built及原检查器均未改写，其余无增删改；824 ASAR、76 ZIP、77data和8普通根文件再次保持，三产物尺寸/SHA不变，进程全空。详见release-0.3.15-final/post-measurement-verification.json。本次没有因性能结果重跑或剔除样本。

## 0.3.15 后续原生文档图片复制与启动筛查（2026-11-12）

本节日期为Home UTC+08:00记录日期。基于已发布源码f308809及同一冻结0.3.15 EXE/ASAR完成后续验收；没有产品、版本、依赖、构建资源或便携包改动。本阶段提交仅包含交接/验证/性能记录和匿名诊断数据，不重复宣称又运行完整289单测或23组发布门禁。

原生文档图片复制使用新隔离profile/session和自建文档/图片/目标目录，真实CUA输入经过产品入口，不调用copy API或拦截dialog/copy/trash/filesystem来替代操作。7项窄范围断言经独立只读核对原始快照支持：
1. 文件菜单打开真实目录框后取消，原路径、文本、dirty、history、源码选区/滚动、源文件和目标父目录sentinel保持。
2. 源码模式下已保存BOM/CRLF文档加入未保存草稿，复制到目标甲的Markdown字节精确匹配草稿及原换行格式；两个不同子目录的同名PNG分别保持，未引用PNG未复制。
3. 真实命令面板再次选择目标甲，已存在同名副本被明确拒绝，不合并、不覆盖、不自动改名；原副本、额外copy-sentinel及父sentinel哈希保持。提示带Electron远程调用错误前缀，核心拒绝内容准确，记录这一显示边界。
4. 同一命令面板再选择不同父路径目标乙，成功生成独立副本，原标签草稿与历史保持，拒绝后没有卡住后续操作。
5. 两副本均经真实原生打开框打开；各自document ID/root下普通、引用式、提示块及HTML图片4处显示点全部解码，两个唯一图片尺寸160×60及120×50，引用不回指原document ID。载入session源文本及磁盘字节精确、clean且无历史。
6. 返回原标签，未保存草稿及独立历史仍在；真实Ctrl+Z只撤销合成输入，Ctrl+Shift+Z恢复，再Undo恢复clean，两个副本不受影响。
7. 原生阶段前后77项便携data、4份合成源文件及最终目标集合哈希保持。数量仅说明该轮即时快照，不保证用户以后运行后的缓存永远不变。

原生worker另记录22:28:38 UTC以Alt+F4正常退出自有实例、helper exit0及随后shell进程检查为空。报告生成脚本的退出/进程/commit字段含声明值，不把这些字段算作7项断言独立证明。后续独立启动筛查在开始前枚举未发现MdDoc/Electron，16轮只对保留的child与已观测PID逐次确认退出；原始报告没有持久化末尾全局枚举时点，匿名JSON已删除硬编码的全局剩余进程0字段，不把逐轮检查或发布文件校验扩大成全系统进程证明。原生框实际目检来自CUA操作记录，落盘PNG只是renderer，不能把它们标成原生对话框截图。

观察脚本未直接调用剪贴板API。本阶段使用CUA文本输入，记录包含可信Ctrl+V与粘贴式input；没有验证系统剪贴板状态及其保全。runtime/final-protection中的clipboardAccessed:false为硬编码声明，不是访问监测。summarize.cjs是会写入report.json/generatedAt的证据汇总与断言生成脚本，不能称可重跑的只读检查器。其首次多余括号SyntaxError保留，仅修辅助脚本后生成报告，未重跑原生操作或改变产品；取消和同名拒绝是预期负向场景。

本轮只覆盖源码模式发起的已保存文档未保存改动。打开副本后富文本current()序列化的空行/尾换行差异不等于磁盘改变。真实回收站回滚、写入失败、锁/权限、并发替换、进程中断、长代码/所有多标签复制及更广IME均未因此通过；没有制造系统故障或修改ACL。原始证据test-output/native-doccopy-0315-20261112仅本地保存，不上传保护文件名、绝对路径或profile快照。

随后固定16次源码单变量启动筛查全部完成，无失败/重试/剔除/强制终止，身份、隔离、内容、正常零退出及已观测PID释放均通过。两臂、夹具、源码、dist含data及根data前后保持。两臂都是0.3.15源码应用，只有renderer对应0.3.14/0.3.15的差异，不能称两版发布EXE受控对照；精确数值、明显背景负载与不能推断整体无回退的限制见PERFORMANCE.md。

筛查后只读复核原发布冻结及824 ASAR文件（456源码/资源、367已安装依赖、1元数据）、76 ZIP、77data和8普通根文件通过，产物SHA与上节一致。报告为test-output/startup-renderer-ab-1794436825852/release-integrity-readonly.json。冻结证据不因新增匿名记录而改写；阶段收尾另对准确新增文件与原冻结集合核对。Git仍仅同步源码与公开文档，原始私有报告、data和dist不提交。

## 0.3.15 Office 残留锁恢复与覆盖更新（2026-11-12）

本节为 Office UTC+08:00 本机构建记录。源码 HEAD b3530a1b47efd77568ac4491e5fcd9d5a6dffb6b 与 origin/main 核对一致，原 dist 为 0.3.11。原有未跟踪 scripts/release-benchmark-owned-process/ 保持不动；本阶段仅补充交接和验证记录，不修改产品源码、依赖或版本。

update-windows.lock 记录的 PID 47132 已退出。通过两轮进程核查确认没有该 updater、相关 npm/build/pack 子进程或 MdDoc 实例在运行；另一个 node 服务属于工作台，没有终止它。将旧锁移动到仓库外备份保留证据，没有删除活跃锁、改变并发保护或强杀进程。ANOMALY meaningless REX prefix 也在成功退出的只读查询、构建及校验命令中出现；本轮实际阻塞是残留锁，不据此声称已查明或修复 ANOMALY 的系统来源。

更新前完整 dist 复制到同级 MdDoc-backup-before-update-20261112-0853，153 个文件逐项 SHA256 一致，其中 75 个 data 文件。随后 build-update.bat --no-pause 正常退出 0：官方 npm 锁定安装、Electron 45.2.3 官方归档 SHA256 校验、build、289/289 单测、16 项源码隔离集成及 pack 全部通过。旧构建经正常打包流程送入回收站，外部完整备份仍保留。

新 dist/win-unpacked/MdDoc.exe 又单独通过 16 项隔离集成，覆盖渲染、无修改保存、源码/富文本往返、图片、离线安全边界、四种导出、外部冲突取消、恢复草稿和关闭前最后输入。只用合成文档和独立 MDDOC_TEST_DATA，未用真实用户 profile 启动。导出检查使用既有内容/签名断言，本阶段未新增 PDF/PNG/Word 实际目检或原生目录/剪贴板/IME 验收。

完整性复核通过：76 个 ZIP 运行文件逐字节对应当前便携目录；456 个包内 src 文件对应当前源码及生成资源；主包元数据与 package.json 的关键字段一致；75 个原 data 文件数量与 SHA256 保持，ZIP 无 data，dist 仅保留本版 ZIP。update-windows.lock 和 pack.lock 已由正常流程清理。此次没有逐项比较全部打包依赖，不将 456 源码文件检查写成 Home 824 文件全包校验。

- EXE SHA256：ffd3e45121f5b15b13ee4edc16717f8bfcc1fc8716fedba39ccec04a865f5f87。
- ASAR SHA256：b6417dba89fa3119e82ae7101c000745223309ef778072ce82dc53fe5cf9958f。
- ZIP：160119389 字节，SHA256 2ddfdc0c38f1fda7deec1226648df3659f46d1c4d3b2f684baa0814010c94c28。

本机证据为 test-output/office-update-20261112.log、office-update-exe-integration-20261112.log、office-update-integrity-20261112.json，以及 integration-1794444870076 和 integration-1794445091004。原始日志、私人快照、备份和 dist 均不提交。本轮未重跑全部 23 组回归或性能基线，不形成跨机器二进制相同、整体性能改善或全部原生场景通过的结论。


## Office 构建互斥专项（记录日期：2026-11-12，UTC+08:00）

本轮应用仍为 0.3.15，未修改 src 或依赖版本；只修改更新/打包脚本、增加共享锁与测试，并更新说明。

- scripts/build-lock.js 通过独占创建统一锁，更新在依赖安装前获取，独立 pack 在资源生成前获取。父更新仅向指定 npm pack 子进程传递临时标识；子进程核对版本、目录、操作、标识和活跃父进程，不能清除父锁。旧版锁仍阻止更新。
- 释放时核对原文件身份和完整锁内容；锁被修改、替换、变成目录/链接或无法清理时保留并报错。已有构建失败不被清理错误覆盖。不根据锁年龄或 PID 消失自动解锁。
- npm run build 通过。首次 npm test 在旧 saved-baseline 测试的子进程处无进展，单独有界执行该测试 4/4 通过；尝试结束原子进程时系统报告进程已不存在，随后只终止经命令和父 PID 核对的本轮 Node 测试 runner，首次整轮退出 1，不计作通过。未修改该测试或放宽断言。最终 node --test --test-concurrency=4 --test-timeout=90000 test/*.test.js：306/306 通过，约 38.6 秒；该挂起根因未归因于产品或锁改动。
- 最终锁/更新/替换专项 38/38 通过，包含真实子进程互斥、通过真实 npm 委托的合成打包、错误/失效标识、父进程退出、旧锁、修改/替换/目录/junction、Windows 环境变量大小写、安装前拒绝，以及既有四个 rename 失败位置的回滚。合成打包不代表完整 electron-builder，后者由下述真实 pack 单独验证。
- 源码与实包 npm run test:integration 各 16 项通过，均为隐藏窗口、独立 profile 与合成文档。涵盖离线渲染、原文/BOM/CRLF、编辑保存与备份、图片边界、四类导出结构/内容断言、冲突取消、恢复及最后输入；对话框是测试替身，不是原生系统交互验收。
- npm run pack 实际完成一次，旧运行包按现有流程进入回收站，当前 75 个 data 文件数量和 SHA256 保持。核对全部 456 个包内 src 文件与当前源码，以及 ZIP 的 76 个普通运行文件与便携目录逐字节一致；ZIP 不含 data，build.lock、pack.lock、update-windows.lock 均不存在。现有未跟踪 scripts/release-benchmark-owned-process/ 未修改或提交。
- 本机 EXE SHA256：ffd3e45121f5b15b13ee4edc16717f8bfcc1fc8716fedba39ccec04a865f5f87；app.asar：b6417dba89fa3119e82ae7101c000745223309ef778072ce82dc53fe5cf9958f；ZIP：2835b3ac11414895cacdd7384839dafab2fd0cf0fdb5482f2286e2b1ccb73c24。另一电脑本地构建不承诺二进制相同。
- 本轮没有重跑完整 build-update.bat/npm ci、全部 23 组功能矩阵、导出目检、原生 IME/剪贴板或性能基线，不扩大这些历史验收结论。独立 npm ci/npm run build 仍须由使用者避免并发；锁检查和最终删除之间不是原子系统事务，不能保证抵御其他程序恶意替换路径，也不能阻止用户在打包中途启动程序。

本机证据：test-output/office-build-lock-{focused,all-unit,integration,pack,exe-integration}.log、office-build-lock-integrity.json、office-build-lock-data-before.json。证据及私人数据均不提交 Git。


## 0.3.16 Office TXT 原文通道（记录日期：2026-11-12，UTC+08:00）

本节记录源码与本机便携包阶段验收，不代表正式发布日期。TXT 范围限有效 UTF-8（可含 BOM），LF/CRLF/无换行可编辑，混合/独立 CR 只读。保留原字节、独立标签历史、最终输入及恢复；不增加 C/H/JSON、语法高亮、图片/Markdown 导出或网络能力。

### 已执行与证据范围

- npm run build 通过；全量单测以 bounded concurrency=4、单项 timeout=90000 运行，冻结源码最终 322/322 通过，0 失败/跳过（test-output/txt-unit-release-candidate.log）。早先各轮 319/320/321 项均全部通过，不能相加作为独立用例总数。
- 新增 TXT Electron 回归最终 17 项通过，包括 15 个 BOM/EOL/末尾换行夹具的精确字节矩阵、BOM-only、正文开头 U+FEFF、CRLF 编辑/撤销/重做、跨 Markdown/TXT 标签、另存取消和强制 .txt 后缀、外部冲突取消、只读 clean/dirty IPC 伪造、DOM/历史/替换攻击、图片/导出/副本 IPC 拒绝、恢复元数据、最终输入和窗口关闭刷新。对真实 Lute 转换方法加探针，TXT 操作未调用转换。
- 新增恢复 Electron harness 4/4 通过：可编辑 CRLF+BOM 草稿重启及精确另存、混合及旧同质 TXT 草稿只读/取消保存/原样另存、非法 v3 元数据整体拒绝且恢复文件字节保留。该 harness 为源码启动前注入确定性对话框，不是新 EXE 或原生对话框验收。最终报告 test-output/txt-recovery-1794447293553/report.json；startupQuitRequested=true、invalidDocumentWindows=0。
- 相关源码回归通过：integration（16 项）、tabs-undo、composition、document-drop（增加可信 TXT 与不支持 JSON）、search、performance-budget（12 项机制/资源预算）、layout、unified-toolbar（9 项）。既有 tabs-undo 的启动恢复子项仍属源码 harness。
- 已检查实际 TXT editable/readonly 及 840px 窄窗口截图像素：原文标记、HTML/Mermaid 保持文字，持续只读原因、纯文本模式与无大纲说明可读；没有 Markdown 插入工具。图片位于 test-output/txt-raw-1794447281189/。此检查不替代全部尺寸/系统输入验收。

### 失败、未执行和限制

- 原 test:toolbar 在 bold 的“tooltip is displayed”断言失败，记录在 test-output/txt-source-test-toolbar.log；该旧脚本使用 showInactive 和系统鼠标 hover。未改生产 tooltip、未放宽断言。一次隐藏 CDP forcePseudoState 诊断保留原几何断言，但在 headings opacity=0 失败，记录 test-output/txt-source-toolbar-forced-hover.log。结果属于未完成的悬停验收，不能冒充通过或确认是本功能引入的产品缺陷。
- 两次最初 TXT 脚本失败属于断言假设修正：Vditor 标题文字含可见 # 标记，以及安全另存将 .md 追加为 .md.txt；修正后完整重跑通过，未删除字节/安全断言。恢复 harness 曾误把调试进程退出时机当作启动拒绝，改为验证实际 app.quit 请求、无文档窗口及恢复文件保持，最终通过。
- 最初便携data预打包哈希采集遇EBUSY，核实用户正在运行旧包后停止，没有关闭或触碰用户文档。用户明确关闭后再次核实无进程并完整采集75个data哈希，一次 npm run pack 完成。随后457个包内src文件逐字节匹配、全部76个ZIP运行文件哈希匹配、75个data文件哈希保持，ZIP无data，test-output/build.lock正常清理。审计报告 test-output/txt-package-integrity.json。
- 新功能不宣称完整混合换行编辑；不做换行转换。恢复只读草稿仍可原样另存，任何恢复失败保留原文件。无新重依赖；未跑完整 23 组历史昂贵矩阵，也未形成跨版本受控性能结论。
- 源码导出补充目检：最终 integration-1794447544992 PDF 两页经 Poppler 检查，中文/表格/代码/三个图表/公式/图片可见，未见裁切；最终 PNG 与已检查的前轮完整 PNG 字节相同。DOCX 用隔离 LibreOffice 渲染前轮文件，核对与最终文件全部16个非 core.xml 部件及成员集合一致，内容/排版未见问题，图表和公式仍保留源码。最终 HTML 在隐藏、禁用 JS 的 Electron 中检查顶部视口，底部二次捕获未得到文件，不能写作完整长页目检。证据在最终 integration 目录的 visual-review/ 及前轮 integration-1794446988253/visual-review/word-1.png。该范围不是实包导出或 Microsoft Word 验收；系统 IME、真实剪贴板、原生文件对话框和鼠标悬停范围未扩大。

### 便携包实测与本机摘要

- 实包版本0.3.16，七组隐藏隔离回归全部通过：TXT17、integration16、tabs-undo25（其中末2项仍是源码启动恢复harness）、composition23、document-drop10、performance-budget12和layout组。没有在真实portable data中运行测试。日志 test-output/txt-package-final-test-*.log；TXT最终截图复核与重跑见txt-package-txt-painted.log。
- 实包TXT截图最初因隐藏窗口page.screenshot超时中断，改用官方capturePage的stayHidden/stayAwake，再发现第一帧可能旧/小截图；最终测试辅助函数先触发一次隐藏绘制，等待后再捕获。安全与字节断言未改变，最终17项全部通过；实际目检 test-output/txt-raw-1794448125780/ 的可编辑与840px只读像素，原文、持续提示、工具隐藏和状态显示正常。这是测试捕获适配，不是产品渲染修改。
- 原统一工具栏源码组9项通过，但旧脚本包含showInactive，不能称其全程隐藏。实包隐藏适配去掉该调用后，初轮860px更多按钮位置未及时更新；加入宽度变更后的隐藏绘制后7项通过，仍在高度变更的旧popup断言失败。最终对每个settle一致触发隐藏绘制后，实包9/9全部通过（txt-package-unified-hidden-final.log，unified-toolbar-1794448239958）。相同机制已整理为脚本的MDDOC_TEST_HIDDEN=1选项：保留所有几何/历史/交互断言，不手动调用产品布局函数。所有原断言保留，没有以关闭断言换通过。
- tooltip另一次实包隐藏强制hover加绘制诊断仍在headings显示断言失败，记录txt-package-tooltip-painted.log；停止进一步重试。此门禁仍未通过，不能宣称完整工具提示/原生悬停验收。
- ZIP:160124038字节。EXE SHA-256:48b5265e61fa6ee3a3a1d315c81fa7032799430b21270fb60ebe95a73a950de0；ASAR:655cd7c451e90741adcb642f53a64bbf1a11c7e3895d6e1b31db0e4b7bda7b14；ZIP:9532a47089b264065bc66e764399cb439fac56859d0ebf428e2e4ac21839f551。另一电脑本地重建不保证二进制逐字节相同。

## 0.3.17 Office 外部文件变化（记录日期：2026-11-12，UTC+08:00）

本节是源码及本机构建验收记录，不代表正式发布日期。Markdown/TXT 的外部变化已实现：干净标签自动重新加载，脏标签保留本地文本及历史并提示选择；重新加载会清空该标签旧撤销历史，不自动合并。父目录监听合并事件，30 秒元数据补查不做全文轮询；焦点、激活和同路径重开补查。候选缓存总计最多 48 MiB，单次读取分配不超过 12 MiB 加一个探测字节。

### 冻结源码验收

- 最终 npm run build 通过；node --test --test-concurrency=4 --test-timeout=90000 test/*.test.js 共 352/352 通过，零失败/跳过。日志 external-build-final.log、external-unit-release.log。
- 新增隐藏 Electron 外部刷新 25 组通过：Markdown rich/source、活动/非活动标签、同路径重开、最后按键、保留提示的相同版本重放、新版本提示、确认丢弃、TXT BOM/CRLF/混合换行只读转换、删除/重建/确认期间重现、同尺寸/原子替换、保存后紧随外部写入、繁忙操作、TXT/rich 活动组合取消、查找焦点及输入后撤销。最后补充 A 标签未同步末字与 B 非活动标签重新加载交错，验证 A 的主进程文本及恢复快照不丢失。日志 external-frozen-test-external-refresh.log。
- 新增丢失干净文档恢复 3 组通过：非活动 mixed-EOL TXT 和活动 Markdown 的唯一副本保留、重启后无原路径写权限、TXT 原始字节另存。新增真实 Electron 预留/确认 3 组通过：丢失两次已应用确认后锁定及精确 token 重试、预留期间关闭不留下忙状态、强制崩溃隔离渲染器后恢复原脏草稿并继续新建。日志 external-frozen-test-external-recovery.log、external-reservation-close-final.log。
- 冻结后 integration 16、tabs-undo 25、composition 23、TXT 17 通过（external-frozen-test-*.log）。另通过 TXT 恢复 4、document-drop 10、search、performance-budget 12、layout、unified-toolbar 9、outline-navigation、line-status（external-source-test-*.log）。tabs-undo 的恢复部分及 TXT/外部恢复使用源码启动 harness，不能计作实包原生恢复对话框验收。
- 纯逻辑及监控测试覆盖预留/确认顺序、过期编辑拒绝、应用失败回滚、确认未知时重试锁定、活动/已结束待稳定的组合输入、忙操作、删除即关闭、原路径符号链接改指、确认版本变化、相同字节恢复清除丢失保留、读取后真实路径/大小检查、权限错误、关闭后迟到读取、20 标签共享/独立目录与逐项监听释放。20 个目录的无变化补查新增读取及哈希均为零；候选内存不超预算。这是工作量/资源上限验收，不是整版 CPU、内存或启动性能改善结论。

### 失败记录与验收边界

- 首次确认竞争脚本未正确生成模拟重现文件，随后改为明确等待模拟对话框，再由测试进程写入并解除等待；原取消和两次确认断言保留。两次崩溃恢复驱动遇到 Playwright 将 Page 永久标为 crashed，后改为等待真实 Electron loadURL 完成，再由 webContents 执行相同内容/脏状态/新建断言；未改产品代码绕过崩溃或删除断言。
- 扩展监控测试的一次聚合因新测试缺少右括号失败，修正语法后专项 3/3 通过。另一次聚合 351/352 的唯一失败是版本更新已完成而升级记录写入仍未完成，待文件落地后最终 352/352 通过。早先的 346 项和上述失败均不作为最终全量通过依据。
- 数据安全审查补强读取后真实路径、文件句柄身份和有界读取、原路径保存先验证再规范化、相同字节恢复、关闭/预留交错、保留提示同版本抑制、非活动重新加载同步活动末字；最终关键回归使用补强后的冻结源码。未放宽安全断言。
- 目录监听及有限静默检查不能证明任意其他程序已完成写入；可能短暂显示已稳定的中间版本，不自动追踪移动后的文件名。保存前复查不是跨进程文件系统比较交换，保留原有 .bak。读取/确认异常保留当前文本，未知确认结果会锁定编辑/保存并提供重试。
- 本阶段没有扩大真实系统中文候选选词、系统剪贴板、原生文件对话框或全格式导出目检范围。composition/CDP/模拟对话框验证机制，不冒充操作系统输入验收。原 tooltip hover 门禁仍未解决，本阶段未重复追逐、修改断言或宣称通过。
### 实包与保留数据的最终复核

- 打包曾因真实旧 MdDoc 运行而暂停，没有关闭用户应用或读取其文档。用户确认关闭后再次查无 MdDoc 进程，重新采集 75 个 data 文件哈希（external-prepack-data.json），未复用 0.3.16 快照。一次正常 npm run pack 成功，旧构建进入回收站，未绕过共享锁、占用检查或修改打包脚本。
- 新 EXE 的 11 组相关回归全部通过：external-refresh 25、external-reservation 3、integration 16、tabs-undo 25、composition 23、TXT 17、document-drop 10、performance-budget 12、layout、unified-toolbar 9、line-status。日志 external-package-test-*.log；tabs-undo 最后两项仍明确是源码启动恢复 harness，不算实包原生恢复对话框。所有测试使用隔离 profile 与合成文档，没有使用 portable data 运行测试。
- 实包 1304px 的 source-auto-reloaded.png 与 dirty-notice.png、840px 的 notice-840.png 已目检实际像素：新源码/原选区、TXT 本地内容、横幅文字及三个按钮清楚，未遮挡正文或横向溢出。捕获前先以 capturePage 的 stayHidden/stayAwake 预热并等待后再取实际帧。证据为 external-refresh-1794451329782/、external-notice-visual-1794451554198/。rich-local-preserved.png 是脏内容保留场景，不能描述成干净重新加载。
- 实包测试全部退出后再次检查无 MdDoc 进程并核对：458 个包内 src 文件逐字节匹配当前源码/离线资源，关键 package 元数据一致；全部 76 个 ZIP 运行文件哈希对应便携目录；75 个新基线 data 文件数量及哈希均保持，ZIP 无 data，build.lock 已清理。报告 external-package-integrity.json。此计数是 src 文件与 ZIP 运行文件核对，不冒称全部第三方 ASAR 依赖重新审计。
- 产物：dist/win-unpacked/MdDoc.exe；dist/MdDoc-0.3.17-Windows-x64.zip，160131611 字节。
- EXE SHA-256：43ddffd490715968e2636e0c6ea7bad49de5f0dfd4bb6168292354d893a60b44。
- ASAR SHA-256：8d652f253cd053858e30fe98cff76f6f5bfb56cdf1b987c9243f7b5142fa3b08。
- ZIP SHA-256：e69132c449e7c2e607aa98b67964539ec9c2c44051734f95b6775fd16216998a。

## Office 独立构建与安全替换工具（记录日期：2026-11-12，UTC+08:00）

本轮不改运行时，应用版本仍为 0.3.17，不是新的应用发布。`npm run pack -- --stage-only` 只生成 `test-output/pack-UUID/runtime` 的纯净候选和清单，不访问已安装 dist/data/额外文件；用户可继续使用旧应用。构建完成不代表 UI 测试通过。`npm run pack -- --activate pack-UUID` 是显式后续动作，须先结束测试进程、关闭已安装应用并全程保持关闭。默认 pack 与 BAT 保持完整更新及入口进程检查；共享 build.lock、更新子 pack 借锁和异常锁保留不变。

候选绑定构建输入目录/内容、生成资源及纯净运行目录/ZIP；检查 ASAR 源码和元数据、ZIP 全文件一致性，拒绝链接、不完整、额外内容、同版本源码变化、已消费候选。激活重新复制候选，关闭检查后才采集本次 data/额外文件快照，逐项检查身份、大小、时间、哈希和增删；旧状态不污染可测试候选。开始重命名前消费候选，失败保留新旧树供检查，回滚只重命名。回收失败保留备份，不删除证据。

没有跨进程原子启动/安装锁，仍存在检查与使用的时间窗口；不能宣称运行中替换安全。测试只能使用隔离合成资料，不能运行会清除 MDDOC_TEST_DATA 的 portable-smoke。当前用户已交付 0.3.17 不为验证工具而替换。实际测试结果与阶段产物以 VALIDATION 本节及后续实测记录为准。原未跟踪 scripts/release-benchmark-owned-process/ 保持不变。

最终源码冻结后 npm run build 通过；`node --test --test-concurrency=4 --test-timeout=90000 test/*.test.js` 403/403 通过、无跳过（65.0 秒）。新增 19 项候选身份/ASAR/ZIP、21 项数据保留、11 项工作流测试；原更新/共享锁及真实嵌套 npm 子进程测试保留。初轮 402/403，失败为旧嵌套锁测试的合成身份桩未返回新 manifest 字段，补齐桩后完整重跑通过，未放宽生产校验。证据目录：`test-output/staged-tooling-20261112-112717/`，build.log、unit.log（初轮失败）、unit-final.log（最终通过）。

专项覆盖逐次重命名失败/回滚失败保留、回收失败保留备份、替换后数据变化不盲目回滚、应用在各检查点重启拒绝、候选测试进程拒绝、每次重试新采集数据。真实 Windows FileShare.None 锁与 junction 已测；模拟持续增长/短读验证实际读字节上界。不是所有任意外部并发或文件系统故障的穷尽证明。

### 检查点暂停与尚未完成的实包验收

- 用户要求先阶段 push、之后换 Home 接续，因此本次只保存未完成检查点，提交后暂停。未在 Home 执行，也未替换 Office 已交付的 0.3.17。
- 首次真实 npm run pack -- --stage-only 失败并保留不完整候选 pack-71540cd0-bccf-4509-8fd7-5378c392e93c；stage-build.log 最终为 ASAR source inventory mismatch。源码预期 569 项，实际 458 项，差异 111 项均为 Vditor *.d.ts，无额外实际源码。仍需确认锁定 electron-builder 默认规则并修正校验预期，不能算结构校验或完整暂存成功。
- 尚未完成新候选的实际 EXE 身份/隔离 userData、integration/TXT/external-refresh 回归及真实产物的合成目标激活；用户 dist/data 未修改，未关闭用户应用，未实际激活。403/403 单测仅覆盖当前工具源码与合成夹具，不替代这些未执行环节。
- 环境曾在命令创建前返回 ShellExecuteExW 1223；用户重新明确授权后，正常权限流程的只读核查恢复成功。本次随后仅整理交接和阶段提交，不借此继续开发或追认失败候选。最终 commit/push 以 Git 实际结果为准。

## Home 隔离构建工具接续（记录日期：2026-11-12，UTC+08:00）

本轮从 0bf2ef6 检查点接续，应用运行时代码及依赖未改，应用版本仍为 0.3.17，仅修改构建核验及测试。Home 原有 dist 为 0.3.15，拉取前完成仓库外整份备份并逐项核验 155 文件，其中 data 77 文件；pull 后摘要不变。真实用户 dist/data 没有作为激活或测试 profile。

### 修复与源码检查

- 检查锁定 electron-builder/app-builder-lib 26.18.0 的 fileMatcher：默认 excludedExts 含 d.ts。ASAR 预期源码清单仅新增 `**/*.d.ts` 排除，保持其他路径/字节核对；意外打入的声明文件仍拒绝。声明文件不进入运行包，但仍绑定源码/生成资源身份，变化使候选过期。
- 复核发现旧目录可能在最后一次保存快照核对与重命名之间发生迟到写入。新增移位后旧树内容/路径核对，再允许回收；差异属于安装后不确定性，保留新旧两树而不盲目覆盖。仅忽略重命名导致的身份元数据变化，不忽略文件内容或增删。原本无旧目录按空清单验证。
- 首次新增声明专项为 22/24，两项失败源于合成夹具 types.d.ts 与 types.D.TS 在 Windows 上大小写同名。将后者换为 upper.D.TS 后保留原断言，相关 57 项通过；再补两项旧备份迁移/原不存在专项。完整 npm run build 与 node --test --test-concurrency=2 test/*.test.js 最终 411/411，通过、无跳过。完整测试使用显式并发上限 2。
- 独立只读复核接受该范围内的六个源码/测试文件差异，没有发现其他阻断；这是代码复核，不冒充独立重复运行测试。

### 首轮真实产物与隔离激活

- 新建候选 pack-d599cf96-893b-4ca5-ac8e-3f626077f299，经 npm run pack -- --stage-only 正常完成，使用纯净候选，不复用 Office 失败输出。ASAR 源码/元数据、Electron 运行文件、ZIP 全文件及输入/生成资源/产物清单核验均通过。
- 源码 integration 16/16；该候选实际 EXE 的 integration 16/16、TXT 17/17、external-refresh 25/25，全零退出。各脚本使用合成文档、独立 MDDOC_TEST_DATA 与隐藏窗口；原生对话框仍由测试拦截，不等于系统 IME、剪贴板、对话框验收。
- 已查看该 EXE 的窄窗口混合换行 TXT 只读提示、脏 TXT 外部变化三按钮、代表性导出 PNG（标题、代码、表格、中文、公式及三类 Mermaid）。integration 的 HTML/PDF/DOCX 内容或结构断言通过，不补写未实际重做的完整多格式目检。
- 使用真实候选字节复制到全新隔离根，按真实输入重新生成绑定该根的 manifest，再调用正常 pack main --activate（仅指定隔离 root，无假 identity/guard/recycle）。合成旧 runtime、旧 ZIP、诊断被正常替换并进入回收站；构建之后更新的合成草稿、嵌套额外文件、空目录及无关 dist 文件保留。候选不含 data、已消费候选拒绝复用、共享锁清理、原始候选复验均通过。
- 该激活是实际 Windows 文件/回收站路径配合真实新产物，旧资料全部为自建合成内容。重命名失败、回滚失败、迟到旧树写入等故障分支仍是单测注入，不算真实权限/文件锁/电源中断验证。
- 本机证据保留 test-output/home-stage-tooling-20261112/ 下的 build.log、unit-final.log、stage.log、source-integration.log、candidate-*.log、activate-real.js、activation-real.log 与 activation-real-report.json；原始测试目录由各日志 OUTPUT 记录，不提交。

README 完成说明已更新，所以首轮候选输入身份随后过期；不再用于真实安装。最终文档对应的新候选验收另列如下，不追认旧候选可复用。当前仍没有跨进程原子启动/安装门禁，必须保持被替换应用关闭；真实用户目录未激活、完整 BAT/npm ci、tooltip 门禁、原生矩阵和性能基线未扩大，不宣称整版性能提升。


### 最终文档对应候选验收

- 最终候选为 pack-79214e9e-d558-42f8-8abf-46b56c73c233，正常 stage-only 完成并绑定当前 README。再次运行其真实 EXE：integration 16/16、TXT 17/17、external-refresh 25/25，全零退出。再次执行独立合成根的真实激活，所有保留、回收、候选消费和锁清理断言通过，随后原候选完整复验通过。
- 最终 ASAR 共 826 个文件，其中 458 个 src 源码/资源逐项与当前构建目录核对；关键包元数据校验通过。ZIP 的 76 个运行文件与纯净候选逐项匹配，不含 data。未把仅清点的依赖文件说成全部逐字节对照 node_modules。
- 最终 EXE SHA-256：93876897a9bde5a066565e44d6e67efcc657941f5838561be519d1c090acf13c；ASAR：0b5621a3d9c1d614bfc4f4fbd8c5f6af85bb4bb6dbd24f22d964ca5ec35ff1b5；ZIP：f7eff7af03f9b601f8774ffbc7e845022593cc2683ab49321de4cb31c6447f76（160132586 字节）。这些是本机候选摘要，不保证跨电脑二进制逐字节一致。
- 原始与最终候选分别保留，不复用失效输出。最终验证明确确认文档修改前候选被拒绝为 stale；最终候选的输入摘要仍与当前工作树一致。后续构建输入或生成资源改变仍须重新 stage，不以 Git 提交号或旧测试替代身份校验。
- 验收结束再次核对用户原 dist 的 155 个文件（含 77 个 data 文件）与拉取前备份全部相同，当前没有运行中的 MdDoc 进程，build.lock 不残留。Home 实际安装保持 0.3.15；未借工具验收替换用户运行目录。
- 最终证据在同一 home-stage-tooling-20261112 目录的 stage-final.log、final-integration.log、final-txt.log、final-external-refresh.log、activation-real-final.log、activation-real-final-report.json、final-artifacts.json。合成激活目录和原始报告保留本机，不提交。提交仅包含源码、测试与说明，push 及远端结果以 Git 实际核验为准。

## 0.3.18 Home C/H/JSON 原文阶段（2026-11-12，UTC+08:00 记录）

实现：新增 C/H/JSON 原文通道，不经 Lute；共享 UTF-8/BOM/LF/CRLF 保存与安全另存，混合/独立CR保持只读。恢复写v4并读旧版。单个临时Worker做有界词法着色和JSON检查，使用textContent生成预览；不自动格式化，不执行代码，不验证Schema或重复键。

验证通过：
- `npm run build`，`npm test` 438/438，无跳过（`test-output/raw-formats-unit-final.log`）；含旧Worker迟到message/error/timeout、关闭/重复预览和超大文件不发起Worker的生命周期测试。
- 源应用：`test:code-raw` 25项（`code-raw-1794458273668`），`test:txt` 17项（`txt-raw-1794458304810`），`test:txt-recovery` 7项（`txt-recovery-1794458530317`，源码启动harness，不是实包启动恢复），`test:integration`16项（`integration-1794458348385`），`test:external-refresh`25项（`external-refresh-1794458398402`）。
- 源应用：性能预算12项（`performance-budget-1794458439691`）、布局大/笔记本/窄屏与偏好持久化（`layout-1794458448086`）、多标签/撤销25项（`tabs-undo-1794458474869`）、可信拖入11项（`document-drop-1794458526941`）。
- `npm run pack -- --stage-only`候选 `pack-72d31373-9daa-40d5-a713-4839aa992520`：源输入、ASAR和ZIP内容核对通过。最终真实候选EXE0.3.18：代码格式25项（`code-raw-1794458693059`）、TXT17项（`txt-raw-1794458717692`）、Markdown综合16项（`integration-1794458722108`）、外部刷新25项（`external-refresh-1794458770129`）、性能预算12项（`performance-budget-1794458812274`）。全部采用隔离合成文件及`MDDOC_TEST_DATA`，未把用户便携data作为测试目标。
- 实际截图检查：代码预览浅色、840×650深色及JSON诊断；提高预览16px并去除深色关闭按钮过渡低对比。Escape/关闭/重复打开正常，预览原文完整且恶意HTML只作为文本。Markdown导出PNG与PDF两页已渲染目检；Word正文XML中文标题与两张图片部件已核对。未重新做Word应用分页视觉验收，不将结构校验当视觉通过。

发现与边界：
- 单次源测试出现2秒Worker超时，界面按设计回退而非阻止编辑；后续独立源应用及最终EXE全套通过。不放宽超时门限，不宣称任意机器/负载都能完成着色。
- 初次旧测试分别依赖TXT专用错误文案和JSON不允许拖入，已更新为精确通用错误文案与新格式契约；仍验证可执行文件不能取得打开权限。Vditor标题断言改为允许其原有源码标记，不改变产品行为。
- 1Mi字符JSON原文打开单次源样本173ms、EXE199ms，只是局部诊断，不是冷启动、内存或完整性能结论。大于1Mi字符不检查JSON，大于256Ki字符不启用预览；12000着色标记之后保留原文。默认不做代码格式化/折叠/自动补全/编译。
- 本轮未重做原生系统输入法、文件对话框、剪贴板验收，测试对话框为确定性替身；不继承为新能力原生全验收。原tooltip hover失败仍待处理，未隐藏或改判通过。
- 更新前仓库外完整备份155文件，77个data文件，逐文件哈希相同；实际激活状态见下续记。Git仅提交源码/测试/文档，dist/data/test-output不提交。

激活续记：`npm run pack -- --activate pack-72d31373-9daa-40d5-a713-4839aa992520`成功。Home真实`dist/win-unpacked`现为0.3.18，不再是0.3.15；运行文件与ZIP逐项哈希匹配已通过测试的候选。77个原有data文件与更新前备份逐一哈希相同，更新器核对并保留额外文件，旧构建已送回收站，仓库外备份继续保留。候选已消费，不重复激活。独立核验脚本首次因临时目录模块解析失败，修正为仓库解析后通过，不涉及应用改动。没有启动真实用户profile作为测试。

0.3.18后续工具提示复核：对已安装真实`dist/win-unpacked/MdDoc.exe`设置独立`MDDOC_TEST_DATA`，运行未改断言的`node scripts/toolbar-layout-check.js`，本次全部通过（`toolbar-layout-1794459042729`）。5个按钮×1967/900两种窗口宽度，显示/透明度/裁切几何、反复悬停、Escape、模式往返、深色及键盘聚焦检查完成；两个表格tooltip截图已实际目检，文字完整可读。该结果说明Home当前环境旧门禁可通过，本次没有生产tooltip改动，不能据此宣称修复或确认Office历史失败的根因，也不把自动鼠标hover等同用户手工全矩阵。下一阶段转向原文代码阅读/编辑可用性与有证据的性能优化。

## 0.3.18 Home 原文编辑基线（记录日期：2026-11-12，UTC+08:00）

本阶段仅新增诊断脚本和事实记录，不修改产品源码、不升级版本、不替换 dist。本次CDP insertText路径的性能未达标，不能把字节校验通过当作流畅性验收，也不能泛化为普通键入。输入方式对照更正见PERFORMANCE.md。

- 对已安装真实 0.3.18 EXE 运行 `node test/code-editing.electron.js`，3 个新隔离进程、每轮 C/H/JSON 各约 64 Ki/256 Ki/1 Mi 字符，共 27 组完成。验证可信 CDP 末尾输入、撤销/重做、脏标签切换回来、保存后 BOM/CRLF 全字节一致，以及超限时禁用着色按钮。原始证据：`test-output/code-editing-1794459971546/report.json`。对话框被替身接管，窗口隐藏，不是原生文件对话框、输入法或可见首帧验收。
- 对照未修改的 `test/code-raw.electron.js`，已安装 EXE 原有 25 项全部通过（`code-raw-1794459473700`）。小样本通过不代表中大型原文预览通过。
- 新增 64 Ki C 预览场景连续三次触发 2 秒 Worker 超时，未放宽超时门限。`--preview` 保留独立失败重现，不能列为通过。一次 Worker 时序证据见 `code-editing-1794459516576/report.json`；主报告保留 created/posted/terminated，不推断计算已完成。
- 首次 1 Mi C 极紧凑测试曾发现保存后的文件缺少追加后缀；补充保存前后状态采样后未再次复现。暂未查明是操作忙期间命令跳过、竞争还是测试驱动因素，不宣称已修复，不把后续通过覆盖初次失败。
- 首次 4 Mi C 末尾输入持续数分钟未完成，renderer CPU 累计约 156 秒。仅对核实了父子关系及隔离 profile 的测试实例终止，未终止用户应用。`--large` 现保留有 120 秒退出上限的重现入口；新增上限不能被视为该场景已经通过。
- `--profile` 记录 1 Mi C 输入 CPU profile；`--nowrap`、`--diagnose-ax` 仅用于隔离归因实验，后者临时禁用测试进程 accessibility，绝不作为默认或交付设置。两种实验均未证明有效优化。详见 PERFORMANCE.md。
- 所有测试只写独立 `test-output` 合成文件及隔离 `MDDOC_TEST_DATA`。未用真实便携 data 运行测试；本阶段没有重新验收所有 Markdown、导出或原生剪贴板能力。

最终脚本补阶段记录、ASAR哈希、轮次超时与关标签 session 释放断言后，`node test/code-editing.electron.js --profile` 再通过1Mi C完整流程（`code-editing-1794460224289`）；27组基线采集早于这批诊断记录/释放断言增强，不宣称最终脚本全27组已重跑。

## 0.3.19 忙时命令反馈（记录日期：2026-11-12，UTC+08:00）

- 用实际 `run` Promise 门闩及保存按钮，稳定重现旧 0.3.18 忙时 Save 静默跳过：toast 为空，专项按预期失败。不能据此断言此前单次紧凑1Mi保存失败必为同一根因。
- 最小修复：忙时提示“当前操作未执行，请稍后重试”；外部恢复未确认时提示先“重试恢复”。不排队，避免稍后切换标签后保存错误目标；脏内容继续保留，解锁后显式重试保存。
- 源应用 build、438/438 单元、忙时专项3条、Markdown集成16条、外部刷新25条、性能预算12条通过。日志 `busy-unit.log`、`busy-integration.log`、`busy-external.log`、`busy-budget.log`（均在test-output）；外部刷新证据 `external-refresh-1794460839152`、预算 `performance-budget-1794460880210`。
- 候选 `pack-db1a8bcd-c5ba-43dd-95a0-acb588ee2bad`：结构、ASAR、ZIP源输入验证通过。真实候选 EXE 忙时专项3条、Markdown集成16条通过（`busy-command-1794461027245`、`integration-1794461040506`）；增加截图后的最终专项再通过（`busy-command-1794461232025`），中文错误提示、未保存标记和原文内容已实际目检。
- 最终候选 `node test/code-editing.electron.js --keypress` 完成27组，覆盖C/H/JSON、64Ki/256Ki/1Mi、三轮独立profile，输入、撤销/重做、多标签、保存字节与关闭session释放断言均通过（`code-editing-1794461088514`）。这里使用CDP普通按键，不是此前insertText路径；两种方式不可直接宣称为本版性能提升。
- 更新前正式程序未运行；仓库外完整备份155个文件逐项SHA256相同，其中77个data文件。安全激活成功、旧构建送回收站；77个原有data文件激活后哈希仍相同。正式安装已为0.3.19，ASAR SHA256 `9cc5f2ca007d902a74f060ec3ae5b7bbc3eefd79a7e805890e047127946972bb` 与已测候选一致。完整外部备份保留，Git不包含dist/data/原始证据。
- 未重做全部Markdown视觉/导出应用分页/原生IME与剪贴板矩阵。首次隐藏截图抓到旧帧，已按项目既有方式先唤起绘制再抓最终帧，不把初次截图计为视觉通过。64Ki预览超时及原文助手取消/错误后的状态清理缺口仍另行调查，不能声称本版解决。


## 0.3.20 原文助手状态收束（2026-11-12，Home）

- 修复待完成JSON预览取消后悬挂检查中、Worker错误仍显示生成中、构造/postMessage同步异常残留定时器，以及结束/过期任务回调和旧弹窗控件影响新状态。保持2秒限额、CSP和原文不格式化边界。
- build与445/445单测通过；源状态专项6、原文25、集成16通过。首次布局测试启动超时，不计通过；随后真实候选布局重试通过，1320px截图已目检正文与控制区，未扩大为全部页面视觉验收。
- 真实候选pack-35af4705-4052-4c38-8b41-5c5bf028334a通过ASAR/ZIP结构核验、状态6、原文25、Markdown集成16、布局、可见三轮27组编辑和忙时保存3组回归。可见测试包含9次64Ki预览、UTF-8 BOM/CRLF精确保存、撤销重做、脏标签切换及关闭释放。ASAR SHA256：242930d9e6db3024fd8f2293fcf41fc17ecf39544cd8ff8655846d16551ee15c。
- 最终证据：raw-assist-state-1794463255142、code-raw-1794463282054、integration-1794463314167、layout-1794463363613、code-editing-1794463864592、busy-command-1794464066017，均在忽略的test-output目录。前次code-editing-1794463397698因Home断连仅留下20个部分样本，不计完整通过。
- 状态专项使用故障注入；立即取消为同任务DOM点击，实际Worker恢复另测。编辑键入是Playwright/CDP press，不是Windows物理键盘/IME或系统剪贴板。无新的完整启动/内存性能结论；隐藏窗口预览超时与可见窗口差异详见PERFORMANCE.md，不声称根因已修。

激活结果：外部完整备份155文件，77个原有data文件激活后逐项SHA256一致；正式版本0.3.20且ASAR摘要与上述候选相同。旧运行包由安全激活流程送入回收站，外部备份仍保留。源码与远端提交状态以Git核验为准。


## 0.3.21 查找替换容量保护（2026-11-12，Home）

- 旧0.3.20真实EXE复现：4KiB的a全部替换为4KiB字符串会生成16MiB，编辑区/历史已变16MiB、dirty=true，随后change因文档过大拒绝，磁盘仍4KiB。证据replace-baseline-1794464399340，非仅helper推测。
- 规划函数先流式核算UTF8与编码预算，再生成结果；保留跨段surrogate/CRLF语义，输出片段分批合并。主进程只读预检实际BOM/换行/12MiB文档/48MiB会话边界，renderer在修改前复核owner、版本、输入和查找取消状态。最终change/save守卫仍在；这不是跨进程事务，也未改普通键入/粘贴通道。
- 最终build与461/461单测通过（包含17规划测试与6主进程预算测试）；独立审查另核对52组编码样本，无阻断问题。源实际应用8组、搜索交互、搜索历史4、Markdown集成16、外部刷新25、多标签25通过。初次新专项firstWindow启动超时，不计通过，后续重试及最终版本通过。
- 真实候选pack-dad75626-b10c-4c0f-97ae-7a6425166abe通过结构核验、安全专项8、搜索历史4、原文25、集成16、忙时3；候选ASAR SHA256：c318acb1bef7544d51cc0cc555d5988f3e4578a882fc22d27ba2df7755c4b62b。超限中文提示截图已目检，正文/查找仍可读，非所有页面视觉全验收。
- 安全专项覆盖超限时文本/选区/历史/dirty/磁盘不变、既有恢复快照字节不变、BOM与CRLF实际IPC边界、合法替换一次撤销重做与精确保存、过期版本拒绝、预检期间新输入和关闭查找时取消。不是系统IME或系统剪贴板测试。
- 最终候选证据：replace-capacity-1794465170040（含rejected-replacement.png）、search-history-1794465236998、code-raw-1794465311196、integration-1794465333593、busy-command-1794465388658。源外部刷新external-refresh-1794465040223、多标签tabs-undo-1794465132565。均在忽略的test-output目录，未提交私人内容或运行包。
- 本次未重做整套启动/内存基准；不宣称性能全面提升。查找面板的findMatches结果列表仍沿原逻辑，本版只约束替换规划的临时结果，不宣称海量查找列表已全面有界。

0.3.21激活：完整外部备份155文件，77个原有data文件逐项SHA256保持；正式ASAR与上述候选一致，旧运行包由安全激活送入回收站，外部完整备份保留。


## 0.3.22 紧凑查找索引（2026-11-12，Home）

- UI controller改用1024命中/页的Uint32起止偏移，尾页裁剪，无命中不分配数组页；保留精确总数、UTF16索引、前后环绕及替换取消语义。原公开findMatches仍兼容旧对象结果；编辑后的旧位置恢复改二分。关闭/销毁/跨文档取消时解除旧索引与snapshot引用，不宣称立即归还系统内存。
- build与464/464单测通过；索引专项20项包含Unicode/大小写/全词/字面匹配等价、1024页边界、部分尾页、稀疏存储及原替换预算。独立审查未见关闭重开语义反例。
- 旧0.3.21真实EXE的密集6项基线search-dense-1794465741352通过；新增关闭重开后，源7项search-dense-1794465830423及最终候选7项均通过。合成TXT含65536命中，覆盖跨页首尾环绕、输入后总数刷新、一次替换撤销、全部替换一次撤销重做、BOM/CRLF精确保存及跨文档索引重建。
- 源容量保护8、搜索交互、搜索历史4、集成16、外部刷新25、多标签25通过。真实候选pack-2f84197e-a36e-4ff1-b538-9d2bb7f78a93结构核验、密集7、容量8、历史4、原文25、集成16通过；ASAR SHA256：08b24d9fe63a5daf47053a3ea4f6a89d51717c1be48eb30f36a1c48ce2f93711。
- 最终候选证据：search-dense-1794466345543、replace-capacity-1794466352751、search-history-1794466356935、code-raw-1794466360631、integration-1794466383541。源外部刷新external-refresh-1794466014485、多标签tabs-undo-1794466054630。
- GUI测试退出后独立运行5轮/组Node微基准（共60样本），计heap与ArrayBuffer；1Mi密集调用后保留增量约49.96→8.23MiB，C全词约3.27→0.58MiB。部分非密集场景时间略增，不宣称所有查找更快，也不宣称整应用内存下降同样比例。详细原始数据、方法与限制见PERFORMANCE.md和test-output/search-index-benchmark-1794466139281/results.json。

0.3.22激活：完整外部备份155文件，77个原有data文件激活后逐项SHA256不变；正式版本0.3.22、ASAR与上述候选一致。旧运行包安全回收，外部备份保留。


## 0.3.22 实包内存对照补充（2026-11-12）

无产品代码/版本变更。新增search-process-memory.electron.js，对0.3.21与0.3.22各3次真实EXE启动、54个阶段样本及关闭/隔离/合成文件完整性断言全部通过；最终证据search-process-memory-1794467345718。高密度搜索后总私有提交中位450.4→419.7MiB，未搜索固定成本接近；范围、逐轮数据、自然GC与共享页限制见PERFORMANCE.md。不能把局部索引改善说成整应用84%下降。


## 0.3.22 文本形状诊断复核（2026-11-12）

启动路线9次、同字节文本形状实际EXE9次及同引擎裸textarea9次均完成。只新增诊断脚本，无产品代码或正式包变更，不重新运行SIL或发布新版本。测试使用独立配置与合成输入，实际包路径/配置/可见性、文本长度、磁盘哈希及包哈希按脚本核对；测试窗口全部退出。脚本语法检查通过。方法、未隔离变量和原始报告见PERFORMANCE末节；不能把裸控件控制实验算作产品功能回归或原生键盘验收。


## 0.3.23 打开/保存重复处理回归（2026-11-12）

- build及470单测全部通过。新增规范化3组、只读刷新/来源守卫/保存状态3组；单测计数不是原生输入验证。
- 源码：元数据专项5、C/H/JSON原文25、TXT17、恢复7、多标签25、外部刷新25、完整Markdown集成16通过。证据日志test-output/0323-source-*.log，report目录依次preferences-refresh-1794469155707、code-raw-1794468990112、txt-raw-1794469022569、txt-recovery-1794469027049、tabs-undo-1794469041930、external-refresh-1794469051291、integration-1794469094243。
- 实际候选pack-b9c842d5-0a39-4e27-9a81-f9ff1e23a65a：专项5、原文25、TXT17、多标签25、外部刷新25、集成16通过。报告preferences-refresh-1794469196532、code-raw-1794469215290、txt-raw-1794469239468、tabs-undo-1794469248912、external-refresh-1794469266979、integration-1794469323773。全部独立配置与合成输入，测试窗口退出；没有把测试替身对话框、CDP输入或隐藏窗口当原生系统/视觉验收。
- 完整外部备份155文件逐一哈希验证：MdDoc-backup-before-0323-20261112-154101。激活与用户数据保持结果另见本节后续记录。

激活已成功：正式ASAR SHA256为366ea648d63a7b1beb4729a3b81632b37bc8298516cbe85838d9582dd4077b58，与候选完全一致；77个既有data文件逐个SHA256保持。旧构建按打包策略进回收站，完整外部备份仍保留；候选已消费。无新增原生IME/剪贴板或跨电脑验收声明。


## 0.3.23 固定原文性能矩阵（2026-11-12）

补强版24/24通过，证据raw-performance-matrix-1794470191990/report.json；64KiB/1MiB、14/4096物理行宽、LF/CRLF、各3轮，覆盖编辑、精确undo/redo正文与dirty、保存字节及隔离身份。早期24组探索结果不替代最终断言。脚本语法检查通过；正式包哈希保持，所有测试进程退出。仅新增测试和方法文档，未重新发布产品，不声称原生IME/剪贴板或视觉验收。性能数值与波动见PERFORMANCE末节。


## 0.3.24 统计快速判断（2026-11-12）

- build及472全单测通过，统计8项含全部Unicode/ASCII/取消/去重/预算边界。源码实际统计显示5项（document-statistics-1794471297849）、预算12项（performance-budget-1794470944857）通过。
- 实际候选pack-a6369aae-37b1-49e6-999a-75e65f6b2da1：可见原文25（code-raw-1794471701718）、统计显示5（document-statistics-1794471713624）、预算12（performance-budget-1794471726460）、多标签25（tabs-undo-1794471735766）、完整集成16（integration-1794471753338）通过；真实渲染器CPU对照见PERFORMANCE。均为隔离合成文档/配置，非原生IME或系统剪贴板验收。
- 诚实保留失败：源码隐藏原文回归两次分别在H/C预览出现分析超时（code-raw-1794471035722、1794471495304），未算通过；未修改的正式0.3.23在同条件隐藏C预览也失败（code-raw-1794471665386/runtime.json证明packaged0.3.23、visible=false）。0.3.24候选visible=true同25项断言通过。保留既有隐藏调度/2秒预览边界，不称本次修复，也未放宽超时或跳过断言；测试脚本新增显式可见模式选项。
- 统计显示专项只观察真实DOM和活动文本，不替换scan/publish；文件对话框是测试替身，隐藏计时器节流仅在测试中关闭。备份155文件到MdDoc-backup-before-0324-20261112-161916，全部哈希核对。安全激活与原有data保持结果随后记录。

激活完成并复核：正式0.3.24 ASAR SHA256=700833f8cdee97adb1082b6894079dcb686c96a65769451b57f79a42744633ca，与候选一致；77个既有data文件逐个哈希保持。候选已消费，完整外部备份仍保留，旧构建按策略进入回收站。没有残留MdDoc/electron测试进程。


## 0.3.24 预览生命周期调查（2026-11-12，仅诊断）

本轮不改产品、不改2秒限额、不新增常驻Worker、不改CSP。正式ASAR保持700833f8cdee97adb1082b6894079dcb686c96a65769451b57f79a42744633ca。先前隐藏超时仍是未定因的间歇性边界，不因本轮成功而宣布修复。

1. 仪器化对照：node test/preview-lifecycle.electron.js，直接C文件启动、显式关闭后台节流、透明Worker子类记录构造/发送/消息/错误/终止，Playwright只读Worker时钟探测；3种窗口状态×3轮×3请求，27/27成功。证据preview-lifecycle-1794472225410/report.json。最小化返回后1–71ms收到结果，但观察器、启动路径和节流条件都与默认使用不同，不能单独归因或当零扰动性能。没有Worker内部脚本开始/分析开始与结束记录，因此不能定位之前超时究竟落在哪一步。

2. 默认产品对照：node test/preview-default-lifecycle.electron.js，不设置backgroundThrottling、不探测Worker；运行时9次均核对该设置为true。欢迎页后打开，小C/约64Ki H着色预览、小/约64Ki JSON自动检查，前台/启动隐藏/请求后最小化各3轮，共36/36成功。后台Node等待4秒，不轮询页面或截图；最小化后恢复250ms再一次读取实际结果。12次最小化均核对isMinimized=true，请求返回后12–37ms最小化，早于JSON450ms防抖。证据preview-default-lifecycle-1794472358100/report.json。它证明这些采样里的用户返回结果正常，不证明所有后台环境或全部分析都发生于后台；启动隐藏是人工控制，不是普通最小化。

3. 原完整回归小对照：同0.3.24、相同隐藏设置、相同编辑/保存/undo/redo序列，2轮Playwright鼠标点击与2轮DOM click克隆均25项通过。鼠标报告code-raw-1794472659884/1794472741636，DOM克隆报告code-raw-1794472692713/1794472807645（runtime注明DOM-only clone）。克隆仅把两处预览按钮Playwright click改为DOM click，保留在test-output/code-raw-dom-click.cjs。日志preview-click-*-native.log中的native只是早期标签，实际是Playwright/CDP鼠标，不是原生手工验收。结果未证明点击方法是根因。

源码可确定：deadline在Worker构造后、postMessage前设置；当前onmessage一进入即取消deadline，再创建着色DOM，所以当前请求的着色span构造不能直接解释“分析超时”。仍可能涉及启动/协议取回/执行/投递/主线程调度，暂无因果证据选择其中之一。所有输入哈希保持、无真实data操作，测试进程均退出。

结论：尚未证实普通最小化存在稳定失败；没有依据扩大时限或重构Worker。先保留真实窗口回归与失败证据。后续若改善用户体验，可单独评估仅在分析失败后显示安全的未着色原文（不宣称解决根因），不要为隐藏测试盲目增加后台资源或持续微调。


## 0.3.25 失败预览保留原文（2026-11-12，Home）

- 只改变分析失败的预览显示：构造/发送异常、error/messageerror、Worker 返回 error 和 2 秒超时均显示只读未着色原文，并明确失败、不代表检查通过。使用 textContent，不解析 HTML；256 Ki 字符预览上限、1 Mi JSON 检查上限和正常着色路径不变。没有更改 Worker 超时，也没有修复/定位既有间歇超时根因。
- build 完成；完整单元最终 474/474（0325-unit-final.log）。首轮新增升级记录标题不合格式的两项失败已修正后全量重跑，并未放宽测试。
- 候选 pack-c074e2f9-6c45-47f8-b784-966dfe00c097：故障状态 8 项 raw-assist-state-1794473861974；可见截图复核 8 项 raw-assist-state-1794474812662。包含 256 Ki 原文、HTML/script/实体字面量/emoji/换行，DOM 无子元素、源文本/dirty/磁盘不变；真实 Worker 恢复成功。timeout-fallback.png 实际查看：中文失败原因、未着色说明、代码和关闭按钮可读。
- 候选原文 25 项 code-raw-1794473979947；集成重试 16 项 integration-1794474196744（含导出/冲突/恢复）；性能预算 12 项 performance-budget-1794474438804；候选独立布局 layout-1794474587859（大窗/笔记本/窄屏/字体/源码/clean 状态/偏好持久化）通过。
- 保留未成功记录：源应用首次 raw-assist-state-1794473384714 等待窗口超时；首轮集成 integration-1794474055099 在 fixture 原子保存 rename 遇 EPERM，独立重试通过但占用来源未定位。布局两轮在旧正式 0.3.24 EXE 对照启动阶段超时（0325-layout*.log）；使用 test-output/layout-candidate-only.cjs 仅跳过旧版对照启动，其余候选布局断言不变，不能称同轮新旧对照通过。隐藏截图 raw-assist-state-1794474636825 超时，随后可见截图成功。以上均未计入通过结果，未改产品安全设置。
- 上述 GUI 为 Playwright/CDP 故障注入及实际 Worker 回归，不等于真实系统 IME 或所有机器性能保证。没有新增成功路径全文扫描，也未声称内存/整体速度提升。

- 激活受运行保护阻止：测试残留 PID 52208（父 54040、17:13:32）枚举仍在但 Stop-Process 报不存在，未绕过保护。完整备份 MdDoc-backup-before-0325-20261112-171608 的 155 个文件与当前 dist 逐文件一致，77 data 保持；此时安装仍 0.3.24，0.3.25 仅已验证候选。

- 后续状态：PID 52208 已退出，标准激活成功（0325-activate-success.log），没有绕过保护。原77项data哈希保持；正式ASAR SHA256 3a88105dd50e357c95402965454b5c70b5f62ff1e05770a975ae9ee08ba690e5。初次激活阻塞是历史过程，不再是当前阻塞。


## 0.3.26 保存失败可理解性与编辑保留（2026-11-12 Home）

- 在 document atomicWrite 单点捕获错误并显示中文原因/建议，保留 error cause/code；不套用于偏好写入等后续错误。既有脏状态提交、外部冲突与恢复逻辑不变。提示不声称磁盘完全未改，允许 .bak 等已有副作用。
- build 与完整476单元重跑通过（0326-unit-retry.log）。首轮打包工作流测试临时目录 rename EPERM 导致预期分支不同，保留0326-unit.log；没有改产品重试、测试断言或系统安全设置。
- 保存故障源 save-failure-1794475604772、候选 save-failure-1794475960785 各12项通过：TXT/MD最终目标rename分别抛EPERM/ENOSPC/ENOENT；中文建议、源文本/main dirty/generation、原文件/.bak精确字节、临时清理、恢复文件匹配路径及完整内容、无自动重试、后续外部修改取消和另存精确BOM/CRLF。故障注入不是真实磁盘满/权限/文件锁复现；未声称临时写入或.bak阶段全部覆盖。
- 测试初版使用evaluate中不存在的require，及错误假设TXT另存转LF，均仅修正测试后重跑；产品保持原CRLF规则。失败日志0326-save-source.log及0326-save-source-final.log保留。
- 候选正常原文25项 code-raw-1794475967588；集成16项 integration-1794475977158；恢复7项 txt-recovery-1794476025108通过。此阶段未改变成功路径扫描/渲染，未宣称可量化性能改善。
- 标准激活成功，完整旧版备份MdDoc-backup-before-0326-20261112-173423含155文件，原77项data哈希保持。正式ASAR SHA256 5b756abd8b8c99051702589461cbe09ac7b819fe1b8d38a52066e7eaf8be3e25。本阶段不解决既有Worker间歇超时或Windows偶发EPERM根因。


## 0.3.27 已保存正文与辅助记录失败隔离（2026-11-12 Home）

- 先证据后修复：未修改0.3.26正式EXE，隔离profile只注入preferences.json最终rename失败，save-preferences-failure-1794476273244观察到正文已落盘、main generation=1/clean，renderer generation=0/dirty；解除故障后下一次编辑保存仍因版本过期失败。不是猜测的性能问题。
- 仅在正文保存已提交后catch remember失败，继续recordRecovery/title并返回safeDoc+saveWarning。显式save/save-as接受已保存状态后显示警告，后续输入保存正常；不回滚正文、不自动重试、不捕获正文失败或其他无关异常。关闭/退出的mayLeave消费boolean，不保证显示辅助警告；本阶段未宣称所有入口提示。
- 源普通/另存通过（0327-save-pref-source.log、save-preferences-failure-1794476381460）。候选普通save-preferences-failure-1794476809049、另存1794476812240包含持续失败时第二次编辑保存、main/UI generation和dirty一致、已保存草稿移除、解除故障后第三次保存与recent磁盘持久化、另存原文件不变。
- 正文失败12项save-failure-1794476815653；集成16项integration-1794476824942；多标签25项tabs-undo-1794476903521（崩溃恢复分支为既有source harness）；恢复7项txt-recovery-1794476914004通过。一次多标签入口写错导致MODULE_NOT_FOUND，仅修正为登记npm入口后运行，不算产品失败或通过。
- build完成。系统TEMP的并行/串行全量各遇未改动pack-stage-workflow目录rename EPERM，记录0327-unit.log、0327-unit-serial.log。用工作区全新独立TEMP/TMP运行相同完整476断言，串行全通过（0327-unit-localtemp.log），无修改产品测试断言、无改系统安全设置，不声称系统TEMP根因解决。
- 标准激活成功，备份MdDoc-backup-before-0327-20261112-174919含155文件，77原data哈希保持。正式ASAR SHA256 8dd7e1a5d7d57c8d9f8e1b075fe0936fe2dacdf00dac1b719ec7de23e946fee2。新回归为主进程故障注入，不是硬件或真实文件锁复现；未扩大到所有辅助提交阶段故障保证。


## 0.3.28 打开时辅助记录失败状态一致性（2026-11-12 Home）

- 未改动0.3.27正式EXE隔离复现open-preferences-failure-1794479164168：只注入preferences.json rename失败，loadFile已经切换main活动文档后抛错，renderer仍旧未保存标签；后续保存报“文档已切换”。不把源代码推测当复现。
- 最小修复仅catch loadFile中的remember失败，继续recordRecovery/title，返回safeDoc+openWarning。文件读/类型/容量错误仍正常拒绝。loadDocument完成后对直接打开显示警告。openDroppedFiles/命令行启动会重新safeDoc而丢掉返回警告，故不宣称这些入口提示；一致性修复仍位于共用loadFile。
- 源回归0328-open-source-final.log通过；首轮补丁定位未匹配renderer中文文本，仅修正补丁定位后重跑，无产品规则放宽。实际候选open-preferences-failure-1794479573201通过：UI/main id一致，新文件内容、重复打开tab数量不增、持续prefs故障仍可保存且generation同步、解除故障正常保存、切回旧dirty标签及recovery路径/完整文本保持，原旧文件未改。
- 保存偏好故障save-preferences-failure-1794479579111通过；拖拽document-drop-1794479582323 11项；多标签tabs-undo-1794479586038 25项（崩溃恢复为source harness）；集成integration-1794479594870 16项通过。
- build与相同476单元在工作区独立TEMP串行通过（沿用上阶段避免系统TEMP占用的测试环境，不改变安全设置或断言）。本阶段不重现所有真实锁/磁盘故障、不声称Worker/TEMP根因已修。
- 标准激活成功，完整备份MdDoc-backup-before-0328-20261112-183425含155文件，77原data哈希保持。正式ASAR SHA256 25a9e1ad0f9febf95549c3a71b58f8c88b9f3592009fc7e5eccad70078756cb8。全过程只处理MdDoc及独立测试数据，未操作SIL文件或进程。


## 0.3.29 退出清理失败仍保留确认保护（2026-11-12 Home）

- 未改动0.3.28正式EXE隔离注入recovery.json unlink失败，close-recovery-failure-1794480211954复现：第一次窗口保留但closing已为true，第二段新输入后再次关闭直接退出；磁盘original、recovery仅first unsaved，新输入缺失。这是故障注入证明的逻辑漏洞，不是对真实文件锁来源的证明。
- 最小修复：清理恢复文件成功后才设closing=true/clearTimeout；清理异常返回canceled/error及最新文档列表，保留窗口/脏状态和恢复计时器。成功清理至真正关闭无await插入；不改变原mayLeave选择语义。
- 真实handler单元3项覆盖失败→再次取消、删除前closing仍false、成功顺序、缺文件和保存异常。完整479单元最终通过0329-unit-final.log（独立TEMP串行）。首轮pack-stage-manifest注入未得到预期拒绝：原测试以数值inode猜目标，现精确绑定target open所得fd并断言changed=true；拒绝断言仍在，产品hash/打包校验未改。不凭这次失败断言已确定平台根因。
- 源退出专项0329-close-source-final.log通过。实际候选close-recovery-failure-1794480664865：首轮清理失败中文取消，二次关闭取消保留second unsaved及恢复，第三次保存关闭精确落盘并清理恢复。close-partial-save-1794480669794：A保存/B不保存后清理失败，A renderer/main generation/clean同步，A后续编辑可保存，B完整脏文本/恢复和原磁盘保留。
- 多标签25 tabs-undo-1794480673313（崩溃恢复为source harness）、集成16 integration-1794480682292、恢复7 txt-recovery-1794480738522通过。未关闭真实用户文档、未操作SIL。
- 标准激活成功，完整备份MdDoc-backup-before-0329-20261112-185256含155文件，77原data哈希保持。正式ASAR SHA256 c3c548ff1d0c1bf7884d344f32b0b594c167d2c2cabc1bc49a6cc5f2f65e66c8。未更改权限、安全设置或增加自动重试。


## 0.3.29 日常外部变更安全审计（2026-11-12 Home，无产品改动）

- 不预设新功能或版本，复查外部程序修改/删除文件与本地未保存编辑、输入组合态、多标签的交互。使用现有测试、独立合成文件，未操作用户文件或SIL。
- 正式0.3.29 EXE：external-refresh-1794480997172 25项通过，覆盖clean自动刷新、dirty保留/明确替换、无效UTF8、路径重定向、搜索焦点、输入组合态与undo/redo等；external-reservation-1794481042033 3项通过，覆盖提交应答丢失的精确token重试、占用期间关闭、renderer崩溃后的状态释放和脏草稿保留。
- external-recovery-1794481051063 3项通过，但属于既有source-only启动对话框注入harness：活动/非活动clean文件丢失后保留仅存文本，重启转为无原路径覆盖权限的未命名草稿，混合换行原字节另存。不能称该3项为正式EXE重启验收。
- 所有GUI为Playwright/CDP合成输入/拦截对话框，不等于真实系统IME候选窗或任意编辑器并发保证；测试为确定性后台调度覆盖，不是启动/内存性能基准。
- 本轮无新缺陷证据，故不改变产品、不加版本、不改已通过逻辑；保留0.3.29。正式ASAR仍c3c548ff1d0c1bf7884d344f32b0b594c167d2c2cabc1bc49a6cc5f2f65e66c8，77原data哈希保持，测试结束无MdDoc/electron残留。


## 0.3.29 正式包 C/H/JSON 编辑收尾验收（2026-11-12 Home）

- 补最近打开/退出修复后的正式包原文编辑回归，不新增功能或版本。dist/win-unpacked/MdDoc.exe，可见独立测试窗口，code-raw-1794481176385 全25项通过：C/H/JSON UTF8/BOM/LF/CRLF无编辑保存字节一致、编辑保存/undo/redo、字面文本安全预览、另存后缀、外部clean刷新、混合换行只读与IPC保护、拒绝Markdown操作；无效JSON仍可编辑保存、大JSON容量边界、Markdown未回退。
- Playwright/CDP输入，不等同系统原生IME候选/任意剪贴板来源验收。单次日志中的大JSON open 367ms不是稳定性能基准，不作为速度保证。
- 结合本版已完成的恢复7项（含C/H/JSON）与外部变更审计，当前未发现有证据支撑的新修复需求。停止无目标迭代，保持0.3.29，待真实使用问题或明确高价值需求再推进。
- 正式ASAR与77原data哈希不变，测试结束无MdDoc残留；没有改动或运行SIL。

## 0.3.30 实际文件性能阶段（2026-11-12，Home 记录日期）

- 产品变化仅 line-status 的单次表格转换有界复用、移除未用整行 HTML。归档对比只有 package.json、line-status.js、生成的 changelog.txt 改变，其余运行文件字节一致。两次独立只读审查未发现功能/数据安全阻断。
- build 和 stage-only pack 通过，候选 `pack-56a3269c-2af6-402c-9ed0-1f37d98ec5d8`。
- 最终单元 `node --test --test-concurrency=1 test/*.test.js` 488/488 通过，含新增 9 项缓存测试。此前完整/定向运行各有一次不同外部监听用例超时；未改监听实现/断言，随后定向 29/29、完整 488/488 通过，超时根因未确认。
- 候选 EXE 实际 Lute 差分 6 组及配置变更检查通过，覆盖重复/空/Unicode/链接/代码/数学内容、TH/TD/对齐、限额溢出、非表格、重复遍历。归档源码与当前源码字节一致。初次测试的 Windows ASAR 提取路径有误，测试改为 path.join 后通过，未改产品绕过验证。
- 候选 EXE 回归：集成 16、逐行标记 26、跨标签/撤销/恢复 25、性能预算 12、紧凑表格 9、callout 9 项通过，进程正常结束。日志 `test-output/0330-*-packaged-final.log`。
- 集成覆盖 BOM/CRLF 干净保存、编辑与备份、外部冲突取消、恢复草稿、最后输入即时关闭保存及离线图表/公式。已实际查看代表性紧凑表格界面、PNG、PDF 两页，中文/表格/图表标签完整；HTML 390–1800px 渲染布局和内容检查通过。Word 核对 XML 内容与图片媒体，未做本机 Word 分页重排验收；图表/公式仍为源码。
- 正式 4 轮真实文件对照共 32 次启动，24 次文件副本正确性检查全部通过，32 次正常退出；原始文件未改变。报告 `test-output/startup-files-1794493810800/report.json`，指标/局限见 PERFORMANCE.md。探索失败记录保留，不用于正式性能结论。
- 不覆盖大型/带图片真实文件、系统冷缓存、首帧、长期待机或原生中文输入法候选；不把局部工作减少写成普遍启动/内存提升。
- 一个组合文档写入因含 AGENTS.md 指令修改而被审批拒绝且未执行；已放弃所有指令文件修改，本次仅记录项目性能和验证事实。

- 正式激活完成：旧 dist 外部备份155文件、77个原 data 文件逐个哈希保持；旧构建进入回收站。正式0.3.30的ASAR和ZIP与上述候选完全一致，记录 `test-output/0330-activation-verification.json`。正式路径再次通过 Lute 等价与集成16；日志 `0330-table-lute-installed.log` / `0330-integration-installed.log`。未操作 SIL 文件/进程。


## 0.3.31 Markdown 只读源码对比（2026-11-13，Office 记录日期，UTC）

- 在官方 Electron main 的 2a329d8 基础上开发；未更改 .NET 实验。文件菜单和命令面板提供对比入口，当前标签为左侧快照，右侧可选已打开 Markdown 或主进程文件对话框指定文件。无新依赖、无新全局工具栏、无远程传输。
- 本阶段是独立只读源码视图，不是 Markdown 渲染对比、合并或写回。明确快照来源/时间/未保存状态；文字标明新增、删除、修改；共享滚动和行高、交换、F7/Shift+F7、当前差异回跳、分页、长行分段及 Esc 返回。磁盘快照采用有界同 fd 读取和前后身份检查，但不承诺文件系统原子快照。
- build 通过；算法/API 定向 20 项通过（含 500 组随机 LCS/重构对照、重复标题/行、空文件、末尾 LF、UTF8/BOM/CRLF、读取增长/缩短/同长度变化、IPC 状态守卫）；最终 npm test 为 510/510。初次完整 508 项有 3 项既有 VM harness 因未提供 compareView 而失败，补齐真实新全局依赖并新增 2 项只读命令/拖入守卫后通过，未削弱原断言。
- 源码集成 16、标签/撤销 25 通过：integration-1794559721524、tabs-undo-1794559780825。标签套件的崩溃恢复子项仍属于既有 source harness，不冒充实际 EXE 重启验收。原性能预算虽曾在工具输出显示通过，断线恢复后其 report.json 全为 NUL，布局目录未完成；保留现场并确认无残留测试进程，仅补缺失证据。最终性能预算 12（performance-budget-1794561242567）、三档布局/字号/偏好持久化（layout-1794561262954）、增强对比 12（document-compare-1794561308252）均通过。日志 compare-full-source-final.log 的单测/集成/标签部分有效；补验见 compare-resume-source.log。
- 真实 UI 发现禁用选择控件后焦点落到 body，F7/Esc 未触发。改为仅对比开启时注册的捕获按键和焦点回落，关闭即解除；失焦后的 F7/Shift+F7、Esc、选区、undo/redo、重复打开及迟到选择/Worker 取消均已通过。另修复 Unicode 代理对跨长行分段边界的重叠。
- 初期 Playwright fill 将 588890 字节/12000 行一次注入 textarea 时卡住，尚未进入对比；该失败不当作对比引擎性能。仅核实本测试进程树后终止其 renderer/main，并确认精确隔离 profile 无残留。之后大 fixture 用 value + input 事件设置，验证的是对比、分页和原文保留，不是原生大粘贴/系统输入速度。失败记录 document-compare-1794558706888 / compare-source-fourth.log 保留；键盘失败记录 document-compare-1794558493918 亦保留。
- 候选 pack-63099de3-167b-482b-b2b2-2e4a201a26ad 构建/结构核验通过；实际 0.3.31 EXE 的对比 12、集成 16、性能预算 12 全通过：document-compare-1794561715811、integration-1794561766386、performance-budget-1794561822717，日志 0331-packaged-validation.log。含未保存快照不落盘、浏览不增加标签、取消保留结果、停止真实 Worker、空/相同文档、重复标题、结构化 Markdown 按原文显示且不加载额外 vendor、12000 行有界 DOM、长行 Unicode 分段、合计 42000 行拒绝、原文 TXT 入口守卫。
- 实际查看宽屏对比和 820×650 暗色截图；已查看代表性导出 PNG、PDF 两页，中文/表格/图表标签完整。候选 PNG 与已检查源码 PNG 字节相同；HTML 正文和内嵌图像、Word XML 段落/表格/媒体与图表源码已检查。未做本机 Word 分页/重排验收，Word 图表/公式仍为源码。全部 GUI 用 Playwright/CDP 和拦截文件对话框，不代表原生系统 IME 候选窗或实际对话框键盘验收。
- 六次新旧实包交替启动全部正常退出，结果和限制见 PERFORMANCE；未强制 GC，不宣称关闭后内存立即归还。单份 2 MiB UTF8、合计 2 Mi UTF16 字符/40000 行；预算耗尽明确粗略对齐，保留两侧全文。超过限额拒绝而不截断；本轮没有大型客户文件、长期驻留或任意竞争写入保证。
- 正式激活前确认 MdDoc 未运行，完整备份旧 dist 到 MdDoc-backup-before-0331-2026-11-13T09-26-43-602Z，155 文件逐个哈希核对。77 个既有 data 文件全部保持；旧构建送回收站，外部完整备份保留。正式 EXE/ASAR/ZIP 与已测候选一致，0331-backup-manifest.json / 0331-activation-verification.json 为本地证据。正式路径隔离冒烟 installed-compare-1794562132881 通过，对比关闭后原文干净且字节不变，进程正常退出。没有永久删除备份或操作 SIL 工作区/进程。
- 正式 ASAR SHA-256：af959ff49903042c874b95cf8a687b47f1225fedeab0d81d3d9b2fd0568a881c；ZIP SHA-256：2416d946f24ed53926e504ab63f50fe8c4ecdc395ff6fc4401b1deaac6ce5683。ZIP 78 个条目，无用户 data。Git 仅保存源码、测试和文档，不提交二进制或本地测试/恢复数据。

## 0.3.31 本机 build-update.bat 排障与激活（2026-11-16，记录日期 UTC+08:00）

- 环境：Windows x64（10.0.26200），Node v24.15.0、npm 11.12.1、Git 可用；工作区干净，HEAD 9aa578f287145b6838b3dcbf64a2cc34e09107dc。更新前 dist 为 0.3.30：151 文件、570872871 字节，含 73 个 data 文件。本轮未改产品源码与构建脚本，未提交/推送。
- 用户原始失败（11-16 上午两次双击 BAT，控制台文本未保留）：第一次约 8:48–8:53，单测/集成 16 通过（integration-1794790110302），候选 pack-7d3cfbe4-863e-4df8-8c37-31a555c9863a 于 8:52:55 完成清单，但未创建 activate 目录、未消费，失败在激活前校验；第二次约 8:54–8:55，集成 16 通过（integration-1794790476648），pack-3a11cc8f-263d-4bdc-beee-96dcc384ce1f 仅写出 builder-effective-config.yaml 即退出。失败时段 Defender Operational 无查杀事件、Application 无错误事件。
- 事后复核：对 pack-7d3cfbe4 只读调用 verifyStage 全部通过（输入/产物/ZIP/ASAR 一致），说明第一次产物完好、失败为一过性；单独以相同 CLI 参数复现 electron-builder 成功（exit 0），依赖树齐全（app-builder-lib 全部依赖在位，26.18.0 本就不依赖 app-builder-bin）。原始根因无法事后确证，不虚构；与既有 0.3.25–0.3.29 记录的 TEMP 偶发 EPERM/间歇占用现象一致，未放宽断言、未改安全设置。
- 代理重跑陷阱一：DSH 会话环境含 ELECTRON_RUN_AS_NODE=1（Harness 以 Electron 二进制作 Node），继承后集成测试的 Electron 以纯 Node 模式启动，Playwright 报 "Process failed to launch!"（0331-home-build.log，单测 510 通过、集成失败）。冒烟对照：带变量时 electron.exe --version 输出 v24.22.2（内置 Node），清除后输出 v45.2.3。用户双击环境无此变量，今早两次集成均通过。
- 代理重跑陷阱二：在 BAT 前内联执行 electron.exe --version，GUI 子系统进程未及时退出（$LASTEXITCODE 为空、输出滞后），npm ci 删除 node_modules 时 electron.exe 被占用，EBUSY unlink 失败（errno -4082，0331-home-build2.log）。确认无残留进程后由 npm ci 按设计整体重装恢复，未手工修补 node_modules。
- 成功轮（0331-home-build3.log，BAT_EXIT=0）：清除 ELECTRON_RUN_AS_NODE、不做内联冒烟；npm ci 314 包、Electron 45.2.3 官方缓存 SHA256 校验、build（549 许可条目）、单测 510/510（约 39.7s）、源码集成 16（integration-1794791868023）、pack-da425def-0134-4e03-abbe-53f5fd6aff0b 构建与结构核验、activate-f335db43-8dfc-43da-b03a-c2ef5b055783 激活，候选 consumed.json 已写，旧构建送回收站（previous-release 目录已空）。
- 激活前备份：整份 dist 以 robocopy /COPY:DAT 复制到仓库外同级 MdDoc-backup-before-0331-2026-11-16T09-12-44，151 文件逐个 SHA256 核验 0 差异；清单 test-output/0331-home-backup-manifest.json。激活后独立复核：73 个 data 文件哈希全部保持、无缺失无新增；dist 内 app.asar/MdDoc.exe/ZIP 与本机候选清单 SHA256 一致；EXE 版本资源 MdDoc 0.3.31.0。
- 正式 EXE 隔离回归（MDDOC_EXECUTABLE 指向 dist\win-unpacked\MdDoc.exe，MDDOC_TEST_DATA 隔离，串行）：集成 16/16（integration-1794792259162，含页脚版本、离线渲染、BOM/CRLF 无改动保存、# 文件名图片、不可信内容/远程/Node 阻断、四格式导出、暗色、外部冲突取消、恢复草稿、真实键盘、关闭.flush）；对比 12/12（document-compare-1794792308364，含按需加载、未保存快照、F7/Esc、交换/保存守卫、浏览/取消/关闭、迟到选择、真实 Worker 停止、BOM/CRLF 空差异、12000 行有界 DOM、Unicode 长行分段、超限拒绝、非 Markdown 守卫）。结束后无 MdDoc/electron 残留进程。日志 0331-home-installed-integration.log、0331-home-installed-compare.log（PowerShell NativeCommandError 仅为 DEP0190 stderr 噪声，退出码 0）。
- 本机正式产物 SHA-256：ASAR b3c7ac11f0bcc13a730071ea1f9ee6506342a1fbb893dd8b6e9cd1e53f13b09c；MdDoc.exe 0f6c7ea24934e930106d65083f7d6c3abc583b6ddbacbfd0f0c4152f35cff955；ZIP 80c3b48b367462c89453169238639ced8e60b906cccd4b5243af69c7dafc54ea8（160153226 字节，78 条目/76 文件/无 data）。与 Office 11-13 产物哈希不同属本地重建正常差异，源码输入相同；不得跨机混用哈希验收。
- 边界：本轮为构建排障与激活验收，未重做启动/内存性能基线、原生系统 IME/对话框/剪贴板、导出内容目检与 Word 分页验收；对比 12 为 CDP 机制回归，不是原生大粘贴/系统输入速度结论。用户原始两次失败的精确根因未确认，保留失败候选 pack-3a11cc8f（不完整，不得激活）与完整未消费候选 pack-7d3cfbe4 供查；后者如后续使用须重新走激活守卫，本轮未复用。外部备份保留，未永久删除。


## 0.3.35 外部二次启动打开文档（2026-11-17 Office，UTC）

- 旧正式 0.3.34 EXE 隔离双进程复现：第二个真实进程传入相对中文/空格/# 文件，原生 second-instance 确实到达，但仍只有第一标签。证据：test-output/second-instance-before-1794919330297/report.json。测试只拦截该旧版的 show/focus 以免显示窗口，不修改磁盘 EXE。
- 新增 test:second-instance：真实启动两个 Windows 进程、共享唯一测试数据目录，读取实际 Electron native 事件，不使用合成 emit。最终源码 8/8，8 次 native handoff，单一原窗口；包括初始多参数、相对路径、重复路径大小写、脏输入/undo/redo、加载门闩期间连续请求、错误后续继续，以及原有应用内打开和拖入。证据：test-output/second-instance-1794920317191/{runtime,report,cleanup}.json；所有自建进程正常关闭。
- npm run build 通过；源码集成 17/17、tabs-undo 25/25、document-drop 11/11。证据分别为 test-output/integration-1794920222942、tabs-undo-1794920286283、document-drop-1794920307067；汇总日志 test-output/0335-runtime-validation.log。
- 最终 npm test 为 509/514 通过，5 项失败（非跳过）：build-lock 的 standalone pack 与 nested npm pack 两项，update-windows 的三类 pre-existing lock。运行中的用户 MdDoc 路径读取返回 null，原 assertNotRunning 正确 fail-closed，使这些测试在锁断言前停止。未修改打包脚本或安全断言。未修改原 3906411 导出到隔离目录，对应 30 项为 25 过/同 5 失败，证据 test-output/0335-baseline-lock-tests.log；最终新代码日志 test-output/0335-unit-final.log。新参数/队列 22 项和格式/原文档状态定向合计 54/54 通过。
- 首轮 485/512 中另外 22 项已解决：日期标题使用项目既定分隔符；旧文本 VM 夹具补充真实存在的 process.cwd API。没有删除或放宽断言，未把首次失败记录当作通过。
- 边界：未操作系统文件关联或 Explorer 原生双击；显式同一 EXE + 参数的真实 Windows 进程入口已覆盖。应用内 Open 的选择框为 stub，文件拖入通过 Chromium CDP 可信事件；composition/external-uncertain 是门闩机制验证，不是系统 IME。不同便携目录仍各自隔离。无整机冷启动/内存改善声明。
- 此记录提交时 Office 正式程序仍在运行，为保护数据未替换；后续精确提交的 --stage-only 候选需另验 EXE/ZIP，候选路径不等于正式激活。
- 源码性能预算 12/12 通过，证据 test-output/performance-budget-1794920401850/report.json：按需加载、缓存失效、线性 DOM 预算及 1 MiB 源码优先保持；这不是冷启动/总内存对照。
