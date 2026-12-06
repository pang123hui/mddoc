> **0.11 中文化阶段（2026-11-10）：** 应用可控弹窗与错误提示中文化，自动回归及四类真实取消流程通过。三个最终原生粘贴容量场景仍未完成；用户认可现有限额并要求继续后续工作，不代表全面验收。详见 HANDOFF.md 与 VALIDATION.md。

## Current stage 0.11.0: bounded source/search keyboard plain-text paste (2026-11-09)

In Markdown source and search/replacement fields, an actual browser paste event containing only text/plain is processed synchronously with the same text, selection and capacity checks as the explicit native Paste text menu. Ctrl+V and Shift+Insert do not grant a renderer OS clipboard-reading API. All host tabs, including unvisited documents, contribute to the 24 MiB session budget; individual text remains limited to 12 MiB. A rejected paste leaves text and undo history unchanged. The final replacement is checked for invalid UTF-16, so selecting half of an emoji cannot leave a broken surrogate in the document or search field.

An expired selection snapshot from opening and dismissing the native Edit menu no longer blocks subsequent browser paste indefinitely. Non-expired pending operations still reject overlapping paste rather than replacing their authority.

Scope is deliberately narrow: rich-editor plain text, HTML, RTF, image/files and mixed-format browser paste retain their existing paths. This stage does not make those paths transaction-safe or claim complete paste parity. The native menu is explicitly named 纯文本粘贴（源码/搜索框）. Existing supported image paste is not disabled or silently downgraded to text. Rich Markdown and selected-URL semantics require a separate implementation and verification stage.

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

# MdDoc .NET 8 + WebView2 原型 0.7.0

独立实验原型，复用现有编辑器，不覆盖正式MdDoc，不是功能等价替代品。只用测试副本，不作重要文档唯一编辑器。原型版本由Version.props统一，与正式MdDoc0.3.6版本独立。

## 运行与数据

解压后打开MdDoc.WebView2.Prototype.exe。需要Windows x64、.NET Desktop Runtime8和Microsoft Edge WebView2 Runtime；包内不含运行时，不自动安装系统组件。Launch.ps1 -CheckOnly检查.NET前置条件。缺运行时的真实未安装机器尚未验收。.NET8支持截止2026-11-10，正式迁移前应选受支持LTS。

数据在程序旁prototype-data，与正式版隔离。同一数据目录只允许一个实例；需要可写目录。仅支持本地固定磁盘，拒绝UNC、网络盘、设备路径及重解析点。备份位于原文件旁，以.mddoc-backup-时间-随机值.bak命名，不自动清理。

## 支持与限制

- 多标签、富文本/源码编辑，严格UTF-8解码、BOM与CRLF/LF保留。未修改不重写；保存使用原子替换、备份和外部修改冲突检测。最多20篇，单篇12MiB、会话24MiB UTF-8。
- 实验草稿恢复：编辑后750ms防抖保存脏文档，不自动覆盖原文件。恢复快照不含原路径；启动Yes恢复为新的未保存Untitled，No明确丢弃快照，Cancel保留快照并禁用本次恢复写入。空草稿也保持未保存。无可靠保存基线显示灰色未知，实际保存后建立绿色基线。突然退出前尚未写入的输入可能丢失。
- 坏JSON、不兼容版本和中断.pending文件保留，不静默覆盖；错误时明确告警，应手动保存文档。全部保存或明确丢弃后才清空快照。
- 主题、字号、阅读宽度持久化；写入失败会报错并回滚界面，避免显示未保存设置。
- 最近文件最多10条持久化，界面仅显示文件名和不可猜测的会话ID；打开时重新校验本地路径/文件。原生打开、另存成功后更新；启动参数不会自动登记。列表写失败不误报文档保存失败，保存提示保留告警，退出保存后会先显示原生告警。缺失/不安全目标拒绝且保留当前未保存文档。
- PDF/PNG在禁脚本、消息、网络和后续导航的隔离WebView渲染。输入最多1,900,000字节UTF-8；PNG宽1100、高最多12000，超限拒绝，不静默截断。公式/图表保留准备后的视觉；PDF分页可能不同，原有链接可能可点击。
- HTML有损简化：固定样式，无可点击链接、远程资源；嵌入PNG受限并重新编码。图表省略；公式仅可靠TeX annotation才保留源码，否则明确占位。导出前确认警告，不宣称保真。
- Word复用稳定导出器浏览器bundle，不含Node运行时。支持的本地PNG/JPEG嵌入，缺失图片为alt，图表/公式为源码，保留表格/列表/引用语义与安全超链接。导出前确认差异；宿主验证ZIP/XML，拒绝宏/OLE/字段等。未做Word桌面视觉验收。
- 仅静态PNG/JPEG图片受限支持，仍不支持其他图片格式、外链打开。复用帮助/更新记录不表示原型功能等价。

## 已验收

Home普通Release真实完成Open、SaveAs、四格式导出确认、取消打开/另存/HTML警告/未保存关闭；磁盘BOM/CRLF及导出内容读回，PDF/PNG看图通过。恢复Yes/No/Cancel、空草稿真实保存0字节、正文恢复保存BOM/CRLF、灰色未知到绿色基线、编辑红标与撤销回绿均通过。不是所有真实文件、系统或路径组合的全面保证。

独立状态7项、存储19项、npm160项通过。历史HTML安全55项、Word13类恶意包、四格式引擎与长文首尾视觉通过。证据见仓库prototypes/webview2/VALIDATION.md及test-output；测试数据不随包分发。

标题ID碰撞已作固定输入hash保护的原型Lute适配，AST单次遍历局部缓存，不跨文档复用；完整保留追加短横的ID规则。161组合及独立335,923序列/28完整输出差分通过。三对同宿主仅Lute不同的100KiB重复标题reload，中位setRichValue从4.553s降至0.454s，loadDocument从5.942s降至1.855s。单对新进程启动11.406s到7.347s仅诊断，不是冷盘或统计结论。首次导航仍约3.5–3.7s待定位。旧同视口比较中原型启动更慢、工作集较小、私有提交并非一致下降，不能宣传全面性能改善。诊断有冷暖顺序及日志开销，不是严格性能结论。

## 构建与安全

在仓库运行powershell -File prototypes/webview2/build.ps1 -Configuration Release -Dotnet SDK绝对路径。使用packages.lock.json锁定还原；输出test-output/webview2/Release，不覆盖正式dist。pack.ps1从Version.props取版本，只创建新ZIP，不覆盖旧包。所有SDK入口关闭开发证书自动生成、首启体验、遥测，不修改系统运行时或证书。

Debug/Profile仅显式测试环境才开CDP、测试尺寸及启动打点；普通Release忽略这些开关。仅Debug双开关可用预定隔离路径自动确认合成测试，绝不可用于日常文件，不在普通Release分发中启用。

消息只由主WebView接收，校验固定来源、方法、文档ID、参数与大小；无Shell、Node、任意路径IPC、Frame桥。路径只来自原生选择或启动参数。静态资源白名单；其他网络、权限、导航、下载拒绝。导出只放行一次宿主构造的精确data URI并绑定NavigationId。HTML重建标签/属性，不信任renderer过滤结果。这不替代完整正式安全审计。


## 0.5.0 Markdown 文件拖入（2026-11-09）

支持原生文件能力传入的 Markdown 拖入新标签；先同步当前最后输入和标签历史，重复打开未保存文档只激活，不从磁盘覆盖。混合 Markdown/图片整批拒绝。多文件逐项报告错误；全部失败保留当前标签。SaveAs 目标已在另一标签打开时拒绝写入。

只接受 WebView2 CoreWebView2File 的真实路径，不接受 JSON 路径；随机单次令牌限60秒/20个，导航失效。纯令牌15项和实际Runtime拖入15项通过；真实原生选择器能力已验证，CDP原生文件拖放不等同Explorer物理手势，后者尚未验收。文件系统重解析点检查不能保证抵御恶意本机并发替换。

### 0.5.0 最终构建验收

Debug/Profile/Release锁定依赖构建成功。最终拖入15项：test-output/webview2-drop-1794232142174/report.json；真实等待61005ms后未消费令牌拒绝且原文不变：test-output/webview2-drop-ttl-1794232196815/report.json；核心9项及四格式实际导出通过，PDF/PNG首尾目视通过：test-output/webview2-regression-1794232154411/report.json。所有测试实例已关闭。

仍未验收子frame投递、恶意本机重解析点并发竞态、Explorer跨窗口物理拖动、拖入后原生关闭取消。既有关闭取消测试不能冒充新增拖入场景已验收。无用户原文进入测试包，不包含运行时。

## 0.6.0 图片阶段范围（2026-11-09）

仅支持静态PNG和RGB/灰度JPEG，读取与归档都重新编码PNG。单图输入/输出4MiB、边长4096、像素16MP；导入最多20图、累计输入/输出16MiB、解码32MP。拒绝APNG/GIF/SVG/CMYK/多图JPEG；JPEG EXIF方向非1及PNG eXIf会拒绝，需事先归正。ICC等元数据剥离，不能保证色彩管理保真。这是阶段性支持，不等于稳定版全部图片格式迁移。

图片只从已授权且仍打开的已保存文档目录读取。无路径恢复草稿/Untitled不能读取原目录或归档。原生选择器、PNG/JPEG文件拖入及有界图片字节导入共用校验；混合Markdown和图片拖入整批拒绝。图片归档为文档旁随机命名PNG，不覆盖已有附件；undo只移除引用，不删除附件，可能留下孤立PNG。批次部分失败保留成功引用并报告错误。跨目录SaveAs默认No告警，不自动复制图片，继续后相对附件可能缺失。

图片读取使用后台单解码，最多64个未完成请求、30秒排队超时，无无界缓存。关闭/SaveAs撤销旧代次；窗口关闭不能强行中断已进入GDI的一次解码，但不得再归档/交付旧结果。路径检查与最终读取句柄核验减少竞态；写入不能保证抵抗恶意本机同时替换目录。

HTML嵌入受限清洗PNG并保留既有排版降级；PDF/PNG以隔离WebView渲染；Word嵌入清洗PNG并保留既有超链接/公式源码限制。导出仍受原型总量和长图限额，不等于无限图片支持。实际四格式验收结果以VALIDATION为准。OS系统剪贴板真实粘贴、Explorer物理拖动、选择器多选部分失败及解码中关闭原生竞态尚未验收；模拟ClipboardEvent/CDP native File不等同这些物理动作。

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
