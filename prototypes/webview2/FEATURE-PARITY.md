## Current stage 0.11.0: bounded source/search keyboard plain-text paste (2026-11-09)

In Markdown source and search/replacement fields, an actual browser paste event containing only text/plain is processed synchronously with the same text, selection and capacity checks as the explicit native Paste text menu. Ctrl+V and Shift+Insert do not grant a renderer OS clipboard-reading API. All host tabs, including unvisited documents, contribute to the 24 MiB session budget; individual text remains limited to 12 MiB. A rejected paste leaves text and undo history unchanged. The final replacement is checked for invalid UTF-16, so selecting half of an emoji cannot leave a broken surrogate in the document or search field.

An expired selection snapshot from opening and dismissing the native Edit menu no longer blocks subsequent browser paste indefinitely. Non-expired pending operations still reject overlapping paste rather than replacing their authority.

Scope is deliberately narrow: rich-editor plain text, HTML, RTF, image/files and mixed-format browser paste retain their existing paths. This stage does not make those paths transaction-safe or claim complete paste parity. The native menu remains explicitly named Paste text (source/search). Existing supported image paste is not disabled or silently downgraded to text. Rich Markdown and selected-URL semantics require a separate implementation and verification stage.

Candidate evidence: source Ctrl+V (webview2-keyboard-paste-1794247306322), search Shift+Insert after settling search rendering (1794247440766), and three document/session/unvisited-tab budget checks (webview2-keyboard-paste-budget-1794247587264). The corrected candidate passed seven additional real-keyboard scenarios (1794248148363), including source/search split-surrogate rejection, native Edit-menu dismissal plus 23.967-second expiry, remaining key/target combinations, readonly and busy rejection. Earlier observer-order and search-selection fixture failures are retained, not rewritten as passes. These are candidate results; final 0.11 binary/resource verification is recorded separately in VALIDATION.md.

## Previous stage 0.10.0: encoded file and session limits (2026-11-09)

Saving preserves the document's LF/CRLF and UTF-8 BOM settings. Before creating a temporary file or backup, strict UTF-8 preparation checks the final encoded file, including CRLF expansion and BOM, against 12 MiB. The post-save host text across all tabs must also remain within 24 MiB (BOM is not in-memory document text). Oversize output is rejected with an explicit message; the implementation does not silently convert line endings, remove BOM, or raise existing budgets. Invalid UTF-16 is rejected rather than replaced.

Opening uses one FileStream with FileShare.Read, bounded initial length, exact read, EOF and final-length checks. Normal concurrent Windows writers are denied while that stream is open. This does not eliminate all OS path or replacement races, and the existing interval between Save's external-change hash check and File.Replace remains a known limitation. Do not interpret this stage as complete concurrent-write protection.

Evidence: old 0.9 actual reproduction webview2-save-size-repro-1794245026133 saved logical 12,582,909 bytes as CRLF+BOM 12,582,913 bytes (limit +1), then a fresh profile could not reopen that same file. The original failed-boundary evidence is retained unchanged.

The new frozen 0.10 Debug matrix webview2-file-boundaries-1794245253042 passed 10 groups / 67 subchecks: eight LF/CRLF, BOM/no-BOM, ASCII/multibyte combinations; oversize Save/SaveAs leaves disk, backup/temp files, recovery, path, dirty state and history unchanged; exact 12 MiB files save, no-op save, Save As and reopen; Open has 18 exact/over/invalid-encoding checks; post-save session has three checks, including exact 24 MiB success. Manifest webview2-final-run-1794245252832 confirms unchanged executable and UI resources. Its 704.154 seconds is sequential test duration, not a performance result. The 25 isolated encoding/read tests also pass; simulated growing/shrinking streams are distinguished from the real Windows sharing check.

Final affected regressions passed on the same frozen Debug executable and complete UI resources: core 9 plus four actual exports and six malicious DOCX rejections (webview2-regression-1794246208164); state/recovery persistence 7 (webview2-state-home-1794246241874); real native window Close then Yes, rejected oversized save with window/state preserved, 2 checks (webview2-close-save-boundary-1794246292378); real native recovery Yes plus restored oversized Save As rejection, 2 checks (webview2-recovery-boundary-1794246627862). Total: 67 boundary subchecks and 20 other checks, plus four exports. Four raster output images match previously visually inspected evidence byte-for-byte. Summary: test-output/webview2-final-0.10-validation.json.

The first recovery harness incorrectly expected an unpublished Safe.bom field; its failed report webview2-recovery-boundary-1794246546125 is preserved. The rerun validates BOM in the actual recovery JSON, with full text/hash, path-null and dirty checks. Recovery No/Cancel and unrelated clipboard suites were not rerun on 0.10. All GUI suites use Debug; the same-source Release build is packaged and inspected separately, not misrepresented as a repeat of every GUI scenario. Earlier stage evidence below is historical, not relabeled as a new 0.10 execution. Native Save As dialog approval/cancellation and hostile filesystem races are not covered by the boundary matrix. Runtime/LTS and certificate settings were not changed; .NET 8 support ends 2026-11-10 and migration remains a separate decision.

## 当前阶段 0.9.0（记录日期 2026-11-09）
新增原生编辑菜单：全选、复制、剪切，以及仅源码/搜索框可用的“纯文本粘贴”。剪切必须先成功写入有界纯文本剪贴板，再复核同一文档、模式、修订、焦点和选区后删除；忙剪贴板或失效时不先删后回滚。Ctrl+X、Shift+Delete复用该事务。键盘契约是产品同步keydown处理器冻结选区，不是物理按键瞬间跨进程原子读取。
复制/剪切最多12MiB UTF-8文本，拒绝NUL和不完整UTF-16；即时渲染复制沿用Vditor的Markdown选区转换。源码/正文使用既有逐标签撤销历史，搜索框保留原生撤销。菜单授权一次使用且10秒过期；失效会明确提示。没有renderer通用剪贴板或CDP接口。
纯文本粘贴只读取Unicode文本，不获取HTML、文件列表或图片；即时渲染目标在读取之前明确拒绝。宿主先检查Windows分配大小，再有界复制；提交前检查12MiB单文档及全部标签24MiB会话预算，包括未访问标签。原生延迟渲染调用不能强制终止：界面2秒超时拒绝粘贴，单后台worker/gate保留到实际调用结束，不自动重试。不能声称完整富文本粘贴、原有Ctrl+V或所有系统剪贴板行为已经对等。
本轮仅经用户批准覆盖合成剪贴板；从未读取、保存或恢复原有用户剪贴板。测试结束留下固定合成COMPLETE标识。冻结版最终回归已通过8套60组；最终与候选测试范围分别记录如下。

### Final 0.9.0 evidence and remaining scope (2026-11-09)
The frozen Debug build passed 8 suites / 60 groups. All eight before/after manifests match the same EXE, DLL and complete UI resources. The Release package is built from the same source with test hooks compiled out; the GUI suites are Debug executions, not a claim that every scenario was rerun on Release.
- menu: 10 groups; test-output/webview2-menu-transaction-1794243515758/report.json
- selectAll: 3 groups; test-output/webview2-selectall-1794244228936/report.json
- core: 9 groups; test-output/webview2-regression-1794244344362/report.json
- imageProtocol: 9 groups; test-output/webview2-image-1794244364979/report.json
- imageInput: 11 groups; test-output/webview2-image-input-1794244374283/report.json
- imageExport: 4 groups; test-output/webview2-image-export-1794244389817/report.json
- orientation: 2 groups; test-output/webview2-orientation-1794244405064/report.json
- shell: 12 groups; test-output/webview2-shell-1794244423644/report.json

Orientation includes all 8 protocol and 8 archived-import samples, plus orientations 6/8 in four exports. Eight final PNG/PDF evidence images match earlier visually inspected evidence byte-for-byte. Summary: test-output/webview2-final-0.9-validation.json.
Candidate-only evidence: keyboard A4 (1794240816989), Paste B10 including unvisited tabs (1794241756482), post-snapshot rejection (1794243151572), and early-listener ordering explanation (1794243300295). These were not relabeled as final binary runs. The old NULL-owner lock anomaly, early-listener timing failure, and historical undo-count failure remain preserved. Exact 1MiB copy/cut and single-step undo/redo succeeded; no peak-memory claim is made.
Stable Electron baseline separately passed build, 160 unit tests, integration-1794243037618, tabs-undo-1794243089763 and performance-budget-1794243099806. These do not replace prototype-specific evidence.
Next data-integrity task: review Save's final CRLF/BOM encoded byte size against OpenPath's 12MiB file limit, then add boundary tests before changing the limit or write path. This is a source-review finding, not a reproduced failure in this stage.
.NET 8 support ends 2026-11-10. Decide migration to a supported LTS before treating this prototype as a supported stable replacement; no system runtime or certificate changes were made.
Full rich HTML/image clipboard paste, existing Ctrl+V parity, hostile delayed-render providers, other image formats/ICC fidelity, physical Explorer gestures and Word desktop visual parity remain separate work. This stage is not complete stable-feature equivalence.

## 当前阶段 0.8.0（记录日期 2026-11-09）
本节覆盖下方历史限制中“JPEG EXIF非1拒绝”的旧状态。JPEG EXIF方向1–8现已校验并归正为PNG，5–8交换宽高；先剥离元数据再解码绘制，最后旋转/镜像，不依赖解码器隐式方向。重复EXIF段、重复方向标签、非法类型/数量/方向/偏移仍拒绝。单图输入输出4MiB、4096边长、1600万像素以及原批量预算不变。
图片粘贴现在只允许当前有焦点且可编辑的源码或即时渲染区域；搜索、帮助、工具栏、隐藏或只读编辑器和忙碌状态不会插入图片或创建附件。没有新增原生剪贴板菜单，也没有访问或覆盖系统剪贴板。
验收：ImageCodec32项纯测试，包括非正方四色角八方向、大小端、非法和重复EXIF。test-output/webview2-orientation-1794236901323/report.json：八方向协议及导入均匹配独立像素期望，6/8四导出方向正确。test-output/webview2-image-input-1794237045666/report.json：11组通过，9种非编辑粘贴事件不改正文、历史、附件或磁盘。合成剪贴板事件不等于真实操作系统剪贴板验收。
仍不支持PNG eXIf、动画PNG/GIF、SVG、CMYK/MPF及更多稳定格式；ICC会被剥离，不能承诺色彩管理保真。渐进JPEG正向样例、物理拖拽、真实系统剪贴板、Word桌面视觉和恶意本地并发竞态仍依既有记录未验。不是完整稳定版替代。系统剪贴板覆盖需用户明确确认后才可测试。

### Final frozen 0.8.0 verification
All reports are under test-output, each with report.json: webview2-orientation-1794237283279 (8 protocol orientations, 8 archived imports, orientations 6/8 in four exports); webview2-image-input-1794237301949 (11 groups including 9 focus-negative cases); webview2-regression-1794237319020 (9 core checks, four exports, 6 malicious DOCX cases); webview2-shell-1794237339457 (12 groups including exact 0.8.0 About version). Six PNG/PDF evidence images match previously visually inspected images byte-for-byte. No system clipboard was accessed; actual cross-application focus loss remains unverified.

---

## 当前阶段 0.7.0（记录日期 2026-11-09）
原型菜单、精确快捷键、缩放/全屏和独立帮助已实现。菜单经 renderer command/flush，不直接保存。Ctrl+Shift+P 为命令面板，Ctrl+P 为 PDF；普通 IR 链接点击仍用于编辑，Ctrl+单击请求外链确认。仅允许 HTTP(S)，显示规范化主机和完整 URL，每次原生确认默认取消；不会在导航失败后自动打开浏览器。确认返回后重新检查页面与窗口生命周期。剪贴板菜单尚未实现，不宣称所有稳定功能等价。
本机原生操作已验证：Help→About 完整版本、Ctrl+Shift+P、输入后 Ctrl+S、F11 全屏和恢复窄窗。菜单 Dock 顺序修复后独立回归精确确认 WebView 800×600，无菜单遮正文。
最终证据（test-output 下，各 report.json）：webview2-shell-1794236311208（12组）；webview2-regression-1794236340871（核心9项及四导出）；webview2-image-1794236365875（A9组）；webview2-image-input-1794236373717（C10组）；webview2-image-export-1794236387375（D4组）。
webview2-link-cancel-1794236429609：CDP Ctrl+单击触发真实原生确认，CUA点击取消；返回 false，正文、历史可用状态、URL、磁盘不变，焦点回编辑器。前后进程快照无新浏览器，但未连续监控所有瞬时进程或已有浏览器导航。
尚未验收：物理 Ctrl+单击、原生 Enter/Escape 默认取消、实际浏览器成功启动、确认期间重载后点击同意。父窗口 CUA Enter/Escape 未关闭模态框，不能标为通过。现有取消按钮实测通过；不增加自动同意测试入口。
下一步优先补这些交互边界与格式对等。PNG/JPEG实验限制、EXIF方向/ICC/动画及其他格式未迁移限制继续有效；不是稳定版完整替代。正式 src/dist、旧包和证书不变。阶段提交/推送由协调者按用户授权统一处理。


---

# Electron 与 WebView2 功能对等清单

记录日期：2026-11-09。基线为稳定Electron源码0.3.6及WebView2 0.5.0源码/验收记录。图片迁移正在独立推进，本清单不把计划或并行未验收代码计为完成。只读盘点未运行GUI或重跑测试。

状态定义：**已实现已验证**表示有对应原型验证记录，且仅覆盖记录所列场景；**有代码未验证**表示代码链路存在但未找到完整原型验收；**缺失**表示宿主或入口未实现；**刻意实验限制**表示安全/实验范围明确收窄，不能称正式功能对等。P0为正式替代前数据/安全门槛，P1为主要功能差距，P2为体验完善。没有总体完成百分比。

## 证据口径

- 稳定宿主：`src/main.js` 的 `registerIPC`、`menu`、`setupProtocol`、`save`、`app.whenReady`；桥：`src/preload.js`；前端：`src/ui/renderer.js` 的 `command`、`flush`、`loadDocument`、`imageFiles`。
- 原型：`Program.cs` 的 `Dispatch`、`Save`、`OpenPath`、`Init`、构造函数；`bridge.js`；`HostDocumentDrop.cs`、`DropTickets.cs`、`HostPersistence.cs`、`SessionStore.cs`、`HostRecentDocuments.cs`、`RecentDocumentsStore.cs`、`adapt-ui.js`。
- 验收：`VALIDATION.md` 的Home原生验收、阶段3/4/5及0.5.0最终构建验收。较早段落与 `HANDOFF.md` 的历史“无恢复/未验收选择器”已被后续记录覆盖，不能当当前结论。
- 稳定Electron测试通过不等于WebView2宿主通过；前端复用、界面显示按钮、桥声明方法也不等于宿主实现。
- 本地test-output证据不随Git保证传输，新电脑应按记录重建/重跑。本文不记录用户文件路径。

## 文件与多文档

| 项目 | 当前原型状态/差距 | 优先级与验收 |
| --- | --- | --- |
| 新建、原生打开、另存、取消 | 已实现已验证。Home普通Release原生Open/SaveAs及取消；`Program.Dispatch/Save` | P0：新构建再测中文/空格/#、覆盖确认、只读/磁盘失败，取消不改状态 |
| UTF-8、BOM、CRLF/LF、未改不重写 | 已实现已验证，原生读回及核心回归有证据；`OpenPath/Save` 对应 `src/file-utils.js` | P0：非法UTF-8、NUL和混合换行额外回归；原型严格UTF-8不等于已覆盖稳定版NUL拒绝 |
| 原子保存、备份、外部修改 | 已实现已验证，但刻意限制：冲突拒绝并要求Save As；稳定版允许用户选择备份后覆盖。原型备份为时间/随机名，稳定版为.bak | P0：保持磁盘与dirty，确认后才可能覆盖；是否恢复显式冲突覆盖流程须决策，不降低保护 |
| 多标签、最后输入、dirty、独立undo/redo | 已实现已验证的关键场景：状态/拖入测试；复用renderer历史但宿主独立 | P0：跨模式、异步change、保存/取消关闭、多草稿、历史容量完整原型回归 |
| 关闭当前标签后的选中位置 | 有代码未验证且语义不同：稳定版选相邻标签，原型选剩余最后一个；`close-document` 对比 `closeDocument` | P2：明确期望，验证左/中/右及非活动标签关闭 |
| Save As占用其他标签目标 | 已实现已验证，阶段5保护 | P0：大小写别名、dirty目标、取消与原文保持 |
| 数量/大小 | 刻意实验限制：同为20标签、单篇12 MiB；稳定会话48 MiB，原型24 MiB | P0：不能宣称等价；评估内存后决定预算，边界不截断/丢数据 |
| Markdown拖入 | 已实现已验证：native-backed File、一次token/TTL、dirty去重、逐项失败；15项与61005ms真实TTL记录 | P0：仍未验Explorer跨窗口物理拖动、subframe投递、拖入后原生关闭取消；本机TOCTOU无保证 |
| 混合Markdown/图片拖入 | 刻意实验限制：原型整批拒绝；稳定版忽略图片并打开Markdown | P1：图片阶段明确分流并验证不插错标签 |
| 启动参数 | 有代码未独立完整验收：原型遍历多个非--参数；稳定版取首个匹配文档参数 | P1：无参数/多个参数/坏参数/恢复并存/重复文件/路径安全 |
| 初始示例 | 差异：稳定版加载welcome.md，原型默认空文档 | P2：产品选择，不能把空页视为启动失败 |

JSON/TXT/C/H扩展处理已暂停，不作为当前必须恢复项；不要通过本清单重新开启该范围。

## 窗口、菜单和快捷键

- **缺失，P1：原生菜单栏。** 稳定版 `src/main.js:menu()` 有文件、编辑、视图、帮助及宿主roles；原型没有MenuStrip或等效菜单。验收菜单可访问性、键盘导航、禁用状态、中文及与前端命令一致。
- **部分实现，P1：快捷键。** 原型 `bridge.js` 明确映射Ctrl+N/O/S、Ctrl+Shift+S、Ctrl+P/W、Ctrl+/。编辑区undo/redo在 `renderer.installHistory()`。稳定菜单还注册Ctrl+F、Ctrl+Alt+F、Ctrl+Shift+P、Ctrl+Alt+O、Ctrl+Tab/Shift+Tab、F8及缩放/全屏roles。前端命令条目仅显示shortcut文本，不是这些快捷键已接线。逐键验证editor/source/search/help/原生dialog焦点、IME组合和重复执行；特别检查Ctrl+Shift+P不被当前bridge当PDF。
- **有代码未完整验收，P1：前端查找/替换、命令面板、快速切标签、专注模式。** `renderer.command()`和模块存在，可通过已接通入口调用；不能把Electron的palette/search专项测试算作原型专项验证。
- **差异，P2：窗口外观/最小尺寸/标题。** 稳定窗口指定minWidth840/minHeight580、图标、动态文件名及dirty标题；原型构造函数仅默认1320×900、固定实验标题，未见相同最小尺寸或动态文件名。应测高DPI、窄窗、多屏、最小化恢复。
- **差异，P1：单实例。** 稳定使用应用单实例锁并在第二次启动恢复/聚焦窗口；原型 `SessionStore` 只锁同一数据目录，第二实例报错而非唤醒。不同隔离profile可并行是实验能力，正式行为需决定并测试。
- **已实现已验证，P0：关闭flush与取消。** 原型带忙时关闭重试，Home原生取消及多文档保存冲突状态同步有证据；新增路径仍需自己的关闭验收。

## 最近、恢复、偏好与数据

| 项目 | 状态与来源 | 验收/决策 |
| --- | --- | --- |
| 最近文件 | 已实现已验证：最多10条持久化、随机会话ID、源路径宿主持有、失败告警；`HostRecentDocuments/RecentDocumentsStore`、阶段4 | P0：缺失/不安全目标不影响dirty；旧ID失效、重复项、写失败、重启。启动参数不自动登记为刻意差异 |
| 恢复 | 已实现已验证：750ms防抖、Yes/No/Cancel、空草稿dirty、无路径Untitled、坏JSON/pending保留；`HostPersistence/SessionStore`、Home阶段3/4 | P0：崩溃/断电仍可能丢最后未落盘输入；不可称零丢失。原型与稳定500ms及恢复格式不同 |
| 偏好 | 已实现已验证：theme/fontSize/pageWidth持久化及写失败UI回滚；`adapt-ui.js`、阶段4 | P1：重启、错误回滚、缩放/布局，不把旧阶段“UI不回滚”继续当当前缺口 |
| 数据目录/锁/备份 | 刻意隔离：稳定data，原型prototype-data；同profile锁，version1存储，与稳定恢复version2不兼容 | P0：不自动读取或覆盖正式数据；未来迁移需显式方案、备份、回滚与验证，不能直接复制替换 |
| 正式升级数据兼容 | 缺失迁移流程 | P0：版本升级/降级、不兼容格式、已有.pending、失败不中断原数据；禁止测试使用真实数据 |

## 图片、外链、帮助、格式

- **图片：截至0.5.0缺失，P0/P1。** `Program.Init`仅静态资源白名单，`imageBase`不意味着本地图片可读；importImages/chooseImages虽列于bridge但未在Dispatch实现。图片迁移按 `IMAGE-MIGRATION-PLAN.md` 的读取+Save As、原生选择、拖粘、导出分阶段验收，未验收的新代码只能标“有代码未验证”。
- **外链：缺失，P1。** 稳定 `register('open-link')` 校验http(s)、原生确认后交系统浏览器；原型openLink落不支持分支。验收允许/取消、非法scheme、长度、主frame/source及不自动联网，禁止直接去掉确认。
- **帮助：部分有代码，P1。** 原型licenses读取压缩许可；其他topic均返回实验说明，因此changelog不是独立原型升级记录，about也不同于稳定内容。`src/ui/help.js`是展示器，不能补宿主内容。验收每个topic、版本来源、许可证完整、离线/纯文本、焦点恢复，不能误称稳定升级内容属于原型。
- **Markdown渲染：有代码且部分已验证，P1。** Vditor、源码、表格、callout、Mermaid、公式、目录、搜索、行状态等前端复用；原型核心/导出有代表性证据，不等于全部专项通过。运行原型相应富文本/源码、撤销、代码块边界、引用、表格、callout、长文导航和布局测试。
- **安全：刻意限制且需持续回归，P0。** 禁网络、权限、导航、子frame桥、DevTools/default context menu，来源校验、有限RPC。WebView2注入桥不是Electron isolated preload；宿主仍必须视renderer为不可信，不靠JS闭包保护路径能力。

## 导出

| 格式 | 原型状态/差距 | 验收 |
| --- | --- | --- |
| PDF | 已实现已验证：核心引擎、Home原生确认、长文首尾目视；隔离WebView | P1：分页、链接、图片阶段、超限、不截断、取消/覆盖；并非完全同版式 |
| PNG | 已实现已验证：原生保存及首尾视觉；固定宽1100、高最多12000 | P1：长图拒绝边界、透明/字体/DPI、图片与峰值内存 |
| HTML | 刻意有损且已验证：宿主白名单重建、固定样式、移除超链接/图表，公式只可靠TeX annotation；受限PNG重编码 | P1：正式替代需决定如何保留稳定输出能力，不能安全退化或把有损宣称保真 |
| Word | 刻意限制且引擎已验证：浏览器bundle、宿主ZIP/XML审查，图表/公式源码、图片alt | P1：稳定版有resolveImage嵌图而原型缺失；Word桌面视觉尚未验，不能只查XML当排版通过 |
| 资源预算 | 刻意实验限制：PDF/PNG输入1,900,000 UTF-8字节，其他导出有独立预算，远低于稳定大输入范围 | P0：合法大文档明确拒绝并保留原文；不能静默截断或盲目增限 |

来源：`Program.Export()`、`ExportPdf.cs`、`ExportPng.cs`、`ExportContent.cs`、`ExportWord.cs`、`word-build.js`，对比 `src/main.js:exportDocument()` / `src/export-docx.js`。验收记录见VALIDATION的阶段2、Home原生、阶段4及0.5最终回归。

## 依赖、分发、升级与性能

- **已实现已验证但非等价分发：** 原型Debug/Profile/Release锁定构建与0.5 ZIP逐文件/许可证/数据排除核验有证据，正式dist未替换。普通Release排除CDP、probe和自动确认标记。依据 `build.ps1`、`pack.ps1`、`Version.props`、VALIDATION阶段5。
- **P0真正迁移决策：受支持LTS。** `MdDoc.WebView2.csproj` 当前net8.0-windows，WebView2 SDK1.0.4314.35、AngleSharp1.10.1；项目已有记录.NET8支持于2026-11-10截止。正式迁移须重新核实官方支持周期，决定目标LTS、架构与安装策略，不擅自安装系统组件。
- **依赖差距：** 稳定包携带Electron运行时；原型不包含.NET Desktop/WebView2 Runtime。缺运行时的真实未安装机器尚未验收，Launch.ps1模拟检查不替代干净机器测试；不得用实验ZIP体积声称完整产品体积改善。
- **构建依赖：** 仍需Node/npm生成前端及Word bundle，发布运行不等于需要Node；NuGet/npm锁定恢复、固定hash适配与许可必须保留。pack.ps1需要PowerShell7，5.1缺Path.GetRelativePath。
- **升级：** 两侧无已实现的联网自动升级器，离线更新记录不等于检查更新；不将自动升级列为现有功能回退。正式替换/备份/回滚、数据兼容与签名策略仍需独立决定，不覆盖运行中EXE或正式数据。
- **性能P1：** 标题ID适配已有等价与特定重复标题收益证据；首次导航仍慢，历史同视口原型启动更慢、私有提交不总下降。必须在功能和视口对齐后重测启动、工作集、私有提交、空闲CPU及长文响应；不猜百分比，不以删功能换成绩。

## 建议后续门槛

1. P0完成图片目录能力/保存引用生命周期及数据安全验证，补Markdown拖入剩余原生/子frame场景；保持隔离实验分发。
2. P1补菜单/快捷键/外链/原型帮助，逐项做真实宿主验收，而非仅依赖前端复用。
3. P0明确LTS与运行时交付、数据迁移/回滚、容量和路径范围；P1明确HTML/Word等保真差距并实现或由产品明确接受限制。
4. 对最终相同构建完成核心、专项、原生交互、包与性能复验后，才讨论正式替代。任何测试未覆盖或失败均保留，不由此清单自动升级为“通过”。
## 0.6.0 最终验收（2026-11-09）

PNG/JPEG实验闭环已通过，不代表稳定版全部图片格式迁移完成。最终Debug/Profile/Release锁定构建成功，主逻辑随后冻结。

- D实际双图HTML/PDF/PNG/Word：test-output/webview2-image-export-1794234673157/report.json。中文空格#100%文件名Word缺图已修，最终DOCX有2个media、2个image关系、2个drawing；四格式实际内容与视觉核验通过。
- A协议9组：test-output/webview2-image-1794234689515/report.json。32个不同1MP文件全200，队列1.210s、bootstrap4.5ms，仅该合成样本，不是一般性能保证。
- C输入10组：test-output/webview2-image-input-1794234698690/report.json。部分成功引用保留、失败告警不被覆盖，8种raw负测含16MiB批预算；编辑/undo及Markdown混合拒绝通过。
- 核心9项与四导出：test-output/webview2-regression-1794234714110/report.json。
- 原生选择PNG/取消/保存/跨目录SaveAs默认No取消：test-output/webview2/image-native/native-report.json。
- 纯ImageCodec28项、HTML55项、Word25恶意包及有效图片包/清洗、前端适配回归通过。

当前只支持静态PNG与RGB/灰度JPEG。单图输入/输出4MiB、4096边/16MP，批20张/16MiB/32MP；拒绝APNG/GIF/SVG/CMYK/多图JPEG、PNG eXIf、JPEG非1 EXIF方向，需先归正。ICC等元数据剥离不保证色彩管理保真。JPEG结构校验+GDI绘制并非独立完整熵码校验器；progressive正向fixture尚未验收。

仍未验收：真实OS剪贴板粘贴、Explorer物理拖动、原生多选部分失败、解码执行中关闭的原生竞态、跨目录SaveAs选择Yes、恶意本机目录并发替换。合成ClipboardEvent/CDP native File不等同物理动作。跨目录不复制附件；撤销不删附件，可能留下孤立PNG。Word桌面程序视觉排版仍未验收。

原型0.6.0不是稳定版完全替代。后续按FEATURE-PARITY继续其余图片格式/方向与色彩策略、原生边界验收及受支持.NET LTS迁移。正式Home dist0.3.2保留，旧原型包/证书不动；阶段提交/push由父线程统一执行。
