## 隔离候选应用检查点与性能决策优先级（2026-11-10 UTC）

新增未接入产品的ir-paste-application适配器、runner及说明。真实C#核心→协调器→实际Vditor DOM→应用自有Undo/Redo，32组通过；独立复跑报告test-output/ir-paste-application-1794306605971/report.json。此前冻结报告1794306409253的9份源码与程序集哈希已核对，独立复审通过；wire前置20组/305断言通过。没有网络尝试、renderer错误，所有自有测试实例已退出。

八个正文变更案例验证精确Markdown/光标及一次Undo/Redo。反向选区、无文本变化和可能触发历史裁剪的情况在取得事件所有权前明确不接管；预算和Unicode等安全失败拒绝，不回退。部分DOM失败不回滚或重试。当前应用Undo只同步Electron宿主，不同步独立C#模型；真实生命周期epoch、跨宿主历史/冲突协调仍未接入，不能称正式迁移完成。

用户最新优先级是速度、响应与内存，而非安装包体积。暂停进一步迁移接入，下一关键里程碑是同机同文档的现有Release对照，结果用于决定是否继续迁移。旧Profile/CDP成绩不代表当前Release。最新受测WebView2产物应为test-output/webview2-transaction-stage-final/Release，不能误用旧默认Release。先取得不干扰用户的可见试测时段，做进程覆盖/观测精度pilot，再决定三次对照；不安装或改变运行时、不清缓存、不碰用户文档/剪贴板/其他窗口。

本阶段未改产品源码、没有pack/dist替换；三个原生容量验收仍未完成。本轮未重复整套产品回归，上一事务阶段证据单独保留。

## 跨语言事务联测检查点（2026-11-10 UTC）

新增独立 prototypes/webview2-paste-wire-tests：真实C#核心进程连接既有JS协调器。20组/305断言通过，编译0警告/错误，20个自有子进程正常退出；独立复跑及复审通过。报告 test-output/paste-wire-final-review/report.json 的10份源码哈希与恢复后的工作区一致。既有核心43组/4,659断言及协调器27组再次通过。

故障注入只延迟、丢弃或重排真实核心响应，不伪造成功。覆盖prepare/commit/status/cancel、丢响应同票据查询、真实响应乱序、版本和本地输入变化、过期/Unknown及一次应用。已修复测试宿主超长Kind错误回显、LF精确帧边界、零RequestId错误响应及独立Unicode负测，包含65,536字节输入输出边界。

仅新增测试目录；原核心、协调器与产品入口均未改。本轮未重复产品build/integration/pack，上一阶段产品回归单独保留。没有覆盖dist或操作剪贴板。JS响应解析依赖自有C#序列化器，不检测恶意重复键，不能称产品IPC安全验收。真实DOM/选区/Undo及冲突重同步仍未实现；三个原生容量验收仍未完成。下一步在隔离编辑器验证候选应用及Undo/Redo，不直接改真实粘贴路由。

## 独立事务核心与协调器检查点（2026-11-10 UTC）

已实现未注册 IPC 的 PasteTransactionCore.cs 和未接入产品的 paste-transaction-coordinator.js。核心43组/4,659断言，协调器27组，独立复跑与复审均通过。核心报告 test-output/paste-core-final-review/report.json；源码哈希匹配。协调器最终日志 test-output/transaction-coordinator-final.log。

修复过时 prepared 票据占满名额；所有正文变更维护宿主自身严格 UTF-8 字节缓存，完整会话预算不信任调用方。24 MiB会话32次小编辑，验证扫描量ASCII从805,308,416降至2,048，CJK从268,438,912降至2,048个UTF-16 code units，仅为确定性工作量，不是耗时/峰值内存成绩。保存基线最坏240 MiB UTF-8等价文本仍保留。

协调器覆盖迟到/乱序/丢响应、取消、重复提交结果、旧版本回执、同回执字段顺序变化、提交后本地新输入、apply失败不重试。commit-unknown仅查询同票据；needs-resync不得重贴或覆盖当前输入。真实跨语言传输、DOM应用、一次Undo/Redo及冲突重同步仍未实现，不能直接接入。

最终基础回归：npm run build、npm test 164/164、integration-1794294031877的16项全部通过；隔离Debug/Release输出test-output/webview2-transaction-stage-final。菜单/焦点/bridge/中文消息合成回归通过。临时环境不可用后通过已有报告核实最终成功，未盲目重跑。没有pack或dist替换；三个原生容量验收仍未完成。

下一步先做真实C#核心与JS协调器的跨语言序列化/故障联测，再设计真实DOM与历史应用层；不改现有格式路径来换取局部通过。

# 当前接续：未接入 IR 候选检查点（2026-11-10 UTC）

新增独立单段落候选与稳定版合成差分，最终19项支持语义/精确光标一致、28项明确拒绝、10项预算/Unicode/清单断言，0失败/0网络请求。报告 test-output/ir-paste-candidate-1794291781120/report.json，详情 IR-PASTE-CANDIDATE.md。经过独立审查，补上最终 Spin 结构白名单与段首空白光标修复。build、164单元测试、integration16和performance-budget12通过。

模块没有产品监听器或提交路径；完整 IR、HTML/图片、自动链接、Undo/Redo和竞态未被本实验取代。没有打包或覆盖 dist，三个最终原生容量场景仍未完成。下一步独立事务核心与故障测试，先解决宿主内容/会话版本、在途change及丢响应，不能直接接入。当前并行的事务实验文件须独立审查，不混入本检查点。

## 中文化阶段交接（记录日期 2026-11-10 UTC）

用户已认可现有限额并要求继续后续工作。本次提交完成应用可控弹窗及错误提示中文化，不代表 0.11 的全部原生剪贴板验收完成，也不代表稳定版功能完全对等。单文档 12 MiB、会话 24 MiB 和未访问标签的最终原生粘贴容量验收三项仍未完成；合成逻辑覆盖与历史候选证据不能替代它们。

Office 已观察到真实 CUA Ctrl+V 的中文 12 MiB 拒绝提示，但新加事件监听器晚于应用拦截器，断言未通过，保留 test-output/webview2-office-manual-budget-1794289570955。随后提早安装监听器的页面重载尝试 1794289730796 未完成可靠验收；该路径已从最终 harness 删除。最终 harness 如实记录 CUA 原生按键和 browser-paste 拒绝轨迹，不声称独立采样 isTrusted，并检查精确测试文本长度。最早手工等待 1794282389577 超时，记录保留。

用户之后已关闭上述测试窗口。再次准备测试时，授权只读核对发现剪贴板不再匹配固定合成文字，因此没有继续粘贴。遵循用户继续推进的要求，不再反复请求复制。未重试被拒的 SetClipboardData，未清空或写入剪贴板；进程查询 Get-CimInstance 返回拒绝访问后也未重试或绕过。新待测窗口不自动关闭；测试窗口清理仍由用户确认。

已验证的中文化与自动回归详见 VALIDATION.md 紧随其后的 Office 记录和 LOCALIZATION.md。正式 Electron dist 未替换，无新分发包；中文 Debug/Profile/Release 隔离构建保留在 test-output/webview2-chinese-final-0.11。后续先单独设计即时渲染纯文本粘贴的安全事务与既有 Markdown/链接/图片行为，不将当前未完成的真实输入项抹去。

---

## 0.11 WIP snapshot for Office handoff (2026-11-10 UTC)

The user explicitly approved committing and pushing this unfinished snapshot now so work can resume on the Office computer. This supersedes older instructions below that prohibited a WIP commit; it does NOT mark acceptance complete or authorize retrying the clipboard denial. The commit containing this note is the handoff checkpoint (obtain its ID with git log). Stop work after the coordinator verifies its push.

0.11 is UNFINISHED / NOT ACCEPTED. Seven final native-input checks remain. Keep the clipboard access-denied stop, the confirmed clipboard-cleared side effect, all retained failures, and the Office build/resume instructions below. The previously pushed and verified prototype is 0.10 (7e335adebdd6ffdeda29755a50e230b9fb62bd14). No new release package is claimed, and the stable Electron distribution is unchanged. Ignored binaries, SDKs, profiles, user data and test-output evidence are not included in this Git snapshot.

---

## Stop checkpoint: clipboard write denied; 0.11 incomplete (2026-11-10 UTC)

The user requested completion of the current 0.11 verification, then coordinator commit/push and STOP, with an Office-computer handoff. No next feature stage is authorized by this checkpoint. Verification is still incomplete, so do not describe 0.11 as finished or perform commit/push based on these results. 0.9 and 0.10 are already pushed; current HEAD is 7e335ad and 0.11 changes remain uncommitted.

### Latest exact blocker

On the latest attempt, CUA was healthy (new .NET getApp completed in 3.6 seconds). Two fixed seed-unicode initializations returned code 3. No Paste, native menu command or clipboard content read was performed. Test report test-output/webview2-keyboard-paste-1794269052828/report.json and manifest test-output/webview2-final-run-1794269052633/manifest.json preserve the failed initialization and controlled false-ACK cleanup; this is not a product failure. The owned prototype was closed and the last CIM check found no residual prototype.

A separate diagnostic helper then made ONE fixed seed attempt with no GUI. OpenClipboard and EmptyClipboard succeeded, but SetClipboardData failed with Win32 error 5, access denied. Its flags were opened=true, emptied=true, transferred=false, contentRead=false. Thus the clipboard was emptied and the synthetic payload was NOT confirmed installed; do not say the previous contents were preserved or that finish/COMPLETE succeeded. No clipboard contents were read. Stop here: no further seed/probe/finish retries, no alternate clipboard tool or API, and no cross-machine attempt intended to bypass this denial. Resume clipboard actions only after the access restriction is resolved and the coordinator explicitly reauthorizes the next attempt with the new facts.

### Evidence and remaining scope

The final 0.11 Debug manifest still matches all 370 files. The final automatic core9/state7/shell12 checks (28 total), four actual engine exports and six hostile DOCX rejections remain valid. Full report/manifest references and EXE/DLL hashes are in the prior handoff section and test-output/webview2-final-0.11-validation.json. That summary must remain completed:false. Final source Unicode and whitespace payload checks already passed. Candidate keyboard/budget passes are not relabeled as final-build executions.

Exactly seven final real-input checks remain: search Unicode and whitespace (2); native Paste text source/search split-surrogate rejection (2); document 12MiB, session 24MiB and unvisited-tab keyboard budget rejection (3). The independent DOM insertText oracle is fixed and documented, but its remaining real-input checks are not complete. The stable Electron search comparison remains uncompleted and is not to be retried merely to replace the independent DOM evidence. Preserve all prior oracle failures, timeouts, controlled aborts, seed failures and diagnostic records.

### Office computer handoff: build without Home path assumptions

Office is a separate Windows computer and checkout, not a suffix appended to a directory name. Verify the selected computer and repository before any command. The earlier Office checkout was <工作目录>; verify it anew instead of assuming it exists. Run the commands below from that checkout's repository root. Nothing below should run automatically just because this handoff was read.

- Obtain the coordinator's eventual pushed commit ID; do not assume uncommitted Home changes are on origin. After reviewing local changes, fetch/pull the explicitly selected commit through the normal authorized workflow. Do not reset/overwrite another checkout or user data.
- git does not transfer ignored node_modules, test-output, portable SDKs, profiles or binary reports. Preserve Home evidence where it is; reference it as Home evidence. Build new Office outputs and manifests rather than copying a claim of identical execution. Never treat Home performance numbers as Office measurements.
- Required: Windows x64, Node/npm for the locked package.json/package-lock.json dependencies, an explicitly verified .NET 8 SDK for building, .NET 8 Windows Desktop Runtime for running, and Microsoft WebView2 Runtime. Only use official authorized dependency sources. Do not auto-install system components, generate/remove certificates, change security settings or substitute an SDK/runtime migration. .NET 8's 2026-11-10 support boundary is already documented; migration is a separate decision, not part of this stop checkpoint.
- build.ps1 derives the repo from PSScriptRoot and accepts -Dotnet. Its fallback SDK location is repo-relative test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe, which may not exist on Office. Set $Dotnet to the verified local SDK executable; never embed Home's D: path in build files. Both build scripts disable telemetry, first-run work and ASP.NET certificate generation.

Preparation/build commands (review dependencies and choose the verified local SDK before executing):

    git status --short
    git rev-parse HEAD
    node --version
    npm --version
    $Dotnet = Read-Host 'Full path to the verified local .NET 8 SDK dotnet.exe'
    & $Dotnet --list-sdks
    & $Dotnet --list-runtimes
    npm ci
    npm run build
    & ./prototypes/webview2/build.ps1 -Configuration Debug -Dotnet $Dotnet
    & ./prototypes/webview2/build.ps1 -Configuration Profile -Dotnet $Dotnet
    & ./prototypes/webview2/build.ps1 -Configuration Release -Dotnet $Dotnet
    & ./prototypes/webview2-clipboard-test-helper/build.ps1 -Dotnet $Dotnet
    & ./test-output/webview2/Release/Launch.ps1 -CheckOnly -DotnetExecutable $Dotnet

The helper build runs only its no-clipboard self-test; building does not authorize seed/read/finish. Do not run scripts/pack.js or npm run pack for this experimental handoff: they concern stable dist. Keep stable dist, user documents and all existing reports untouched. Do not rebuild a configuration while an instance from that output is running.

Remaining verification commands are recorded for AFTER the clipboard access denial is resolved, coordinator clearance is explicit and a native CUA operator has the exclusive GUI slot. They are not authorized retries at the current stop checkpoint:

    $env:MDDOC_WEBVIEW_EXECUTABLE = (Resolve-Path ./test-output/webview2/Debug/MdDoc.WebView2.Prototype.exe).Path
    node scripts/webview2-final-run.js scripts/webview2-keyboard-paste.js --run --clipboard-approved --stages=search-unicode,search-whitespace,source-menu-split-surrogate,search-menu-split-surrogate
    node scripts/webview2-final-run.js scripts/webview2-keyboard-paste-budget.js --run --clipboard-approved

Run one command and one owned GUI instance at a time. Follow each newly generated pending.json with the exact fixed helper seedMode, real requested key/menu operation and actual matching evidence; never use a synthetic ACK or CDP key as a successful native test. Do not read/save/restore the user's preexisting clipboard. Verify final manifest hashes before/after, preserve every failed/partial report, and record the machine and new paths. If clipboard initialization or CUA control is blocked, stop and record the incomplete result rather than switching tools. Only after the seven checks actually pass may the coordinator decide acceptance, commit/push the current stage, record its exact commit, and stop all further development as requested.

---

## Latest resumption outcome: GUI verification remains blocked (2026-11-09 UTC)

0.11 remains INCOMPLETE and UNCOMMITTED. No final acceptance or release claim is made. The previously completed final-build 28 automated checks and four exports remain valid; the remaining native payload, menu and budget checks have not been completed.

Before resuming, all 370 files in the final Debug manifest were rehashed with zero differences; the three remaining test scripts passed syntax checks. No frozen output or packaged README was changed.

Two new isolated attempts were stopped under coordinator direction:

- Stable 0.3.6 source-run Electron search comparison: test-output/webview2-stable-search-oracle-1794266230998/report.json. CUA getApp for the NEW window hung 336.2 seconds before interruption. The operator confirmed no seed, no key, no clipboard read and no successful ACK. The harness received an explicit false ACK solely for controlled cleanup, closed its own Electron window, and retained the incomplete report. This was not a product failure or a completed stable-behavior comparison.
- Final .NET prototype remaining-payload attempt: test-output/webview2-keyboard-paste-1794266697804/report.json; manifest test-output/webview2-final-run-1794266697586/manifest.json. The exact hung operation was CUA listWindows for 179.8 seconds. It had NOT reached getApp, an application permission prompt, seed, key input or clipboard read. The coordinator interrupted the operation; explicit false ACK cleanup closed the owned prototype. The final manifest completed without resource changes. No test case in this attempt passed.

The last CIM check found no remaining prototype or either owned comparison instance. Do not reuse either PID/window handle or automatically retry GUI operations. No additional GUI was started after the second stop. The earlier 587-second getApp/600-second harness timeout and the separate uncertain exec_command CIM/helper-finish attempt remain historical records; they are not the tool identities or outcomes of these latest two attempts.

The search expectation in scripts/webview2-keyboard-paste.js was corrected with coordinator approval using the independent temporary-DOM experiment test-output/webview2-input-normalization-1794248896892/report.json: native insertText editing converts each CRLF, LF or CR line break to one space in a single-line input, unlike the input.value setter that removes line breaks. The original failed setter-oracle report remains unchanged. Exact Unicode/emoji/whitespace, replacement, single Undo/Redo, document/history and disk assertions remain in place; no product code was changed to satisfy the oracle. This corrected oracle and the remaining search payload/native menu/budget scenarios STILL await real-input verification. Stable old-version native search comparison is explicitly unfinished and is not required to reopen the already established independent DOM evidence.

Resume only when the coordinator confirms the GUI tool is healthy and grants a new exclusive window. Remaining final-build scope is unchanged: search Unicode and whitespace payloads, two native Paste text menu split-surrogate rejections, and three real keyboard document/session/unvisited-tab budget checks. Preserve all prior evidence and the current uncommitted state. Do not modify frozen artifacts or commit/push on the basis of this handoff.

---

## 0.11 verification handoff: INCOMPLETE / NOT COMMITTED (2026-11-09)

Repository checkpoint: 0.9 was committed and pushed as 88b33e68283b72ad2277470c22c81781b857b103; 0.10 was committed and pushed as 7e335ad (coordinator-confirmed). The current 0.11 work is uncommitted and has NOT completed acceptance. Debug/Profile/Release outputs were built and frozen, but a successful build is not a completed release. Do not publish, commit, or describe 0.11 as fully verified from this record.

### Frozen 0.11 automated evidence

- Core 9 checks: test-output/webview2-regression-1794249795787/report.json; manifest test-output/webview2-final-run-1794249795559/manifest.json.
- State/recovery persistence 7 checks: test-output/webview2-state-home-1794249815847/report.json; manifest test-output/webview2-final-run-1794249815610/manifest.json.
- Shell 12 checks: test-output/webview2-shell-1794249823615/report.json; manifest test-output/webview2-final-run-1794249823377/manifest.json.
- Total: 28 automated checks passed. Core also completed actual HTML/PDF/PNG/DOCX engine exports and six hostile DOCX rejections. Four PDF/PNG raster evidence files are byte-identical to previously visually inspected synthetic outputs. Fixed Debug export targets are engine tests, not native file-picker acceptance.
- All three manifests record unchanged executable, DLL and complete UI resources. Debug EXE SHA256: ede561e7d9bea875ea31ce53e0c7bcdc76fa8a0ef26892d819ee289b20a92dc8. DLL SHA256: 2a9015e60b4243bbf676856f4e5f34b32578d9438afb58b10aa06df11b360375.
- Summary: test-output/webview2-final-0.11-validation.json deliberately has completed:false and autoRegressionCompleted:true. All automatic test instances were closed; the last process check found no prototype process. Do not launch another GUI until the coordinator releases the current CUA blocker.

### Candidate versus final native evidence

Candidate source CtrlV, search ShiftInsert, and three 12/24MiB/unvisited-tab budget checks passed in reports 1794247306322, 1794247440766 and webview2-keyboard-paste-budget-1794247587264. The corrected candidate passed seven checks in webview2-keyboard-paste-1794248148363: source/search split-surrogate rejection; real native Edit-menu cancellation then expiry (23,967 ms) followed by successful CtrlV; source ShiftInsert; search CtrlV; readonly and busy rejection. These are candidate runs, NOT executions on the final 0.11 hash. The fixes changed UI JavaScript, so an unchanged DLL alone does not establish identical behavior; use the full manifests.

Final 0.11 native payload report test-output/webview2-keyboard-paste-1794248706081/report.json passed source Unicode/emoji and pure-whitespace payloads with exact text and one Undo/Redo. It then failed the predeclared search oracle: actual search editing converted CRLF to one space, while the independent input.value setter oracle removed CRLF. Chinese, emoji and accent characters were retained; document text/history stayed unchanged. Preserve this failed report. Do not silently change the assertion or call it a product data-loss defect without the semantic comparison.

Independent temporary DOM inputs in test-output/webview2-input-normalization-1794248896892/report.json demonstrate that execCommand('insertText') converts CRLF/LF/CR to one space in text/search inputs, while assigning input.value removes those characters. This experiment used no OS clipboard. A real stable 0.3.6 source-run Electron search comparison was then attempted in test-output/webview2-stable-search-oracle-1794248967762/report.json, but did NOT execute a Paste or complete either payload check.

### Exact blocker and retained failures

The CUA getApp read-only selection of the stable test window hung approximately 587 seconds and returned aborted after coordinator intervention. Only the approved fixed Unicode clipboard seed had been written; no CtrlV, actual clipboard read, or ACK occurred. The test harness reached its 600-second ACK timeout and closed its own Electron window. The subsequent unresolved health/cleanup attempt was an exec_command containing a CIM process check plus helper finish, NOT a second CUA call. Its outcome was unknown at the original handoff. On resumption, the coordinator reattached Home and confirmed no remaining test Electron/prototype/helper processes; native GUI resumption still waits for a fresh CUA health result. Stop new GUI/native attempts until that tool state is resolved; never retry an uncertain input action blindly. Last known clipboard data was synthetic, not the user's previous data; completion-marker cleanup after that seed has not been newly verified here.

Also retain observer-order failure 1794247215430, unsettled search-selection failure 1794247306322, and preparation-only aborted budget run 1794248524315 (explicit false ACK before any native input, not a product failure). The old 0.9 encoded-save defect and all 0.10 boundary reports remain intact. No test evidence was deleted or rewritten as passed.

### Resume sequence

1. Confirm CUA health and explicit GUI ownership with the coordinator/main. Do not reuse old PID/window handles. Use only approved synthetic clipboard fixtures; never read/save/restore the prior user clipboard.
2. Complete stable search real CtrlV comparison for fixed Unicode and whitespace. If the independent editing/default-Paste evidence agrees, adopt an explicit editing-semantics oracle, preserving all Unicode/whitespace and Undo/Redo assertions and the previous failure report.
3. Complete final 0.11 search Unicode/whitespace checks and two actual native Paste text menu split-surrogate rejection checks. These were not reached in the interrupted final payload run.
4. Re-run final-build three real keyboard budget cases: 12MiB document, 24MiB session, and an unvisited nonempty host tab. Old candidate passes cannot replace these final checks.
5. Close only owned test processes, finish the synthetic clipboard session through its approved helper, verify resource manifests again, and report remaining gaps before packaging/commit/push. The coordinator owns those actions.

Rich-editor plain text, HTML/RTF, images/files and mixed-format Paste remain outside the new bounded source/search transaction claim. Synthetic ClipboardEvent negatives do not prove a real trusted keyboard Paste or native mixed-format behavior. No external browser or network test is required for the remaining steps.

---

## Current stage 0.11.0: bounded source/search keyboard plain-text paste (2026-11-09)

In Markdown source and search/replacement fields, an actual browser paste event containing only text/plain is processed synchronously with the same text, selection and capacity checks as the explicit native Paste text menu. Ctrl+V and Shift+Insert do not grant a renderer OS clipboard-reading API. All host tabs, including unvisited documents, contribute to the 24 MiB session budget; individual text remains limited to 12 MiB. A rejected paste leaves text and undo history unchanged. The final replacement is checked for invalid UTF-16, so selecting half of an emoji cannot leave a broken surrogate in the document or search field.

An expired selection snapshot from opening and dismissing the native Edit menu no longer blocks subsequent browser paste indefinitely. Non-expired pending operations still reject overlapping paste rather than replacing their authority.

Scope is deliberately narrow: rich-editor plain text, HTML, RTF, image/files and mixed-format browser paste retain their existing paths. This stage does not make those paths transaction-safe or claim complete paste parity. The native menu remains explicitly named Paste text (source/search). Existing supported image paste is not disabled or silently downgraded to text. Rich Markdown and selected-URL semantics require a separate implementation and verification stage.

Candidate evidence: source Ctrl+V (webview2-keyboard-paste-1794247306322), search Shift+Insert after settling search rendering (1794247440766), and three document/session/unvisited-tab budget checks (webview2-keyboard-paste-budget-1794247587264). The corrected candidate passed seven additional real-keyboard scenarios (1794248148363), including source/search split-surrogate rejection, native Edit-menu dismissal plus 23.967-second expiry, remaining key/target combinations, readonly and busy rejection. Earlier observer-order and search-selection fixture failures are retained, not rewritten as passes. These are candidate results; final 0.11 binary/resource verification is recorded separately in VALIDATION.md.

## Previous stage 0.10.0: encoded file and session limits (2026-11-09)

### Verified 0.10.0 Release package
Archive: test-output/webview2/MdDoc-WebView2-Prototype-0.10.0-Windows-x64.zip. ZIP 8,129,433 bytes; extracted 27,390,483 bytes; 470 files. SHA256: 4C65E40CCB3908C711785C103AAC8E4360382340636EF1319205B3E5318C6048.
Every entry matches its Release source byte-for-byte; per-file hashes and exclusions are recorded in test-output/webview2/package-verification-0.10.0.json. Required project/WebView2/AngleSharp/Word licenses and host notices are present. No runtime, profile, synthetic documents or clipboard helper is included. Release test/CDP/trace hooks were checked statically, not by a new GUI launch. Packaged README and other package files were not changed after ZIP creation. Old packages and stable dist were preserved; coordinator owns commit/push.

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

### Release package 0.9.0 (verified 2026-11-09)
- Archive: test-output/webview2/MdDoc-WebView2-Prototype-0.9.0-Windows-x64.zip
- ZIP bytes: 8,126,423; unpacked bytes: 27,382,825; files: 470.
- SHA256: 13B2D88B58AD063CC7070C4D7543EA18946715732FCDFEC7E24BFD168E70C98F.
- Every ZIP entry matches the corresponding Release file byte-for-byte; package-verification-0.9.0.json records all per-file hashes. Required project, WebView2, AngleSharp, Word bundle and host notices are present. Compressed help remains under ui/vendor; redundant raw help and bundles are excluded.
- No .NET/WebView2 runtime, profile, synthetic test data or clipboard helper included. Static Release DLL inspection confirms CDP port, clipboard trace and test hook strings absent. This is not a new runtime GUI launch test.
- README was finalized before packing; no packaged file was changed afterward. Previous packages and stable dist remain intact. Stage commit/push is handled separately by the coordinator.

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

# MdDoc WebView2 原型：跨电脑继续开发交接

记录日期：2026-11-09。用户要求先完成阶段版本、提交并记录后续工作，可能换电脑继续。当前按用户批准继续阶段3，阶段完成本地提交。不要把原型替换正式版；不要默认 push。

## 历史阶段4：原型0.4.0（2026-11-09）

阶段3提交9725b091已经用户明确要求push；阶段4随后以30aa8d8提交并按用户授权push，后续不自动push。本节覆盖下方历史状态。正式Home dist0.3.2、旧原型包和证书保持不动。

已接入持久最近文件及偏好写失败UI回滚。Recent最多10条，加载仅词法校验，native批准路径登记，renderer仅basename/opaque ID；ID每次进程重新生成，同会话按钮不会因重排错开文档。访问时再次校验Fixed本地盘、祖先重解析点及存在性。损坏/pending保留；列表失败不否定实际文档保存成功。真实退出保存告警已CUA验收，确认后正常退出并读回保存内容。

Lute重复标题去重是明确热点。原型构建按固定hash适配，仅单次AST walk局部successor路径压缩，保持原ID追加短横语义。自测161fixture和独立335923序列/28完整输出差分通过。三对同宿主仅Lute不同，100KiB重复标题reload中位setRichValue4.553→0.454s、loadDocument5.942→1.855s。不是全部文档通用或冷启动统计；单对新进程11.406→7.347s仅诊断，首次导航仍3.5–3.7s。

最终证据：persistence1794230459303、state1794230466632、regression1794230474727；三对summary在webview2-frontend-home-1794230631577/three-pair-summary.json；启动1794230657906/1794230671151。文档和输出全部合成测试，Word桌面视觉仍未验收。

下一步：定位首次资源导航/初始化成本；单独实现并安全验收Markdown原生拖入（已有dirty文档上第二文件必须新标签、原文保留）。AdditionalObjects/CoreWebView2File.Path路线仅调研，必须测试伪造File/Blob/普通对象/合成拖拽无法获取任意路径，不能接受renderer路径字符串。图片拖拽是另一项，不与Markdown混称。受支持LTS迁移仍待确认环境方案，不能继续把.NET8作为长期正式目标。

## Home阶段3：独立原型0.3.0（2026-11-09）

本节覆盖下方阶段1/2历史状态。Home仓库已快进至5a996da；既有两个原型阶段已在远端。本阶段提交包含本节，用 git log -1 --format=%H -- prototypes/webview2/HANDOFF.md 查询准确哈希；提交前远端为5a996da，本阶段未push，换电脑前先核实同步状态。Home正式dist0.3.2保留，不把它当作源码0.3.6基线。

Version.props统一宿主显示、程序集和包名为0.3.0-webview2-PROTOTYPE，与正式MdDoc0.3.6无关。普通Release已真实验收Open、SaveAs、四格式保存及取消；BOM/CRLF和导出文件读回通过，PDF/PNG看图通过。保存/撤销的绿色基线和红色修改标记正常。

实验SessionStore/HostPersistence已接入：profile独占、原子有界恢复、无原路径草稿、空草稿ForceDirty、24MiB UTF8总量、坏/pending不覆盖。恢复Yes/No/Cancel已真实验收：取消保留旧快照；恢复显示未保存Untitled和灰色未知基线；实际保存才全绿；空草稿保存0字节；全部保存或明确丢弃后清空快照。恢复不会自动重开或覆盖原文件。

偏好写入失败时Host保留旧值，但复用前端先乐观更新UI，只报错未回滚，重启恢复旧值，这是已知限制。仍缺持久最近文件、本地文档图片、图片导入/拖拽、外链打开；HTML有损简化，Word桌面视觉未验收。不能作重要原件唯一编辑器。

Home npm160项、存储19项、状态7项及4次启动诊断通过。startup报告webview2-startup-home-1794228640360/report.json：环境约9ms、Ensure263–334ms；导航2.62–3.32s，100KiB导航后ready仍6.56–7.02s。trace写盘57–275ms且冷暖顺序混杂，仅作诊断，不能据此宣传优化。下一步定位本地资源加载与前端初始化/渲染，暂不重复20轮基准。

SDK8.0.427隔离使用，调用禁证书生成/首启体验/遥测；不安装系统组件、不动旧localhost证书。三配置及普通Release0.3.0包已完成，468文件核验通过。包为test-output/webview2/MdDoc-WebView2-Prototype-0.3.0-Windows-x64.zip，ZIP 8,059,254字节，解压27,224,628字节；SHA256 3fbff1bbc63ccf46e355d74d7861c9610280cbb312226254f3a52aba2650208c。包和ignored测试证据不随Git同步，新电脑需重建。

### Home阶段新增验证命令与下一步

- powershell -File prototypes/webview2-session-tests/run.ps1 -Dotnet SDK_PATH：19项纯存储测试，不启GUI。
- node scripts/webview2-startup-selftest.js：启动诊断纯逻辑自测。
- 将MDDOC_WEBVIEW_EXECUTABLE设为当前仓库Debug EXE绝对路径，node scripts/webview2-state-check.js --run：偏好/容量/快照7项合成端到端，需要独占GUI。
- 将该变量改为Profile EXE，node scripts/webview2-startup-phases.js --run：4次启动阶段诊断；不要拿Home旧dist0.3.2作0.3.6对照。
- 原生真实恢复Yes/No/Cancel仍需在普通Release用合成profile复验；应用控制需有效批准。发现用户操作时先刷新观察，避免抢焦点，不复用旧PID/窗口ID。
- 下一步优先采样100KiB前端初始化/资源加载CPU与耗时，按证据优化后做语义、编辑和导出回归；再评估图片/拖拽/最近文件及HTML保真。偏好写失败UI未回滚与.NET8支持截止仍需处理，不扩大本次已验收范围。
- 最终稳定源码回归：npm run build、npm test 160项、integration-1794228806681全部通过，正式dist未替换。

## 阶段1/2历史记录（以下未完成事项以Home状态为准）
## 先读与定位

1. 读仓库 AGENTS.md、此文件、同目录 README.md 与 VALIDATION.md。
2. 核对 git status、git log 和远端，不覆盖新电脑上的用户改动。所有下列命令从仓库根目录运行。
3. 稳定 Electron 版本为0.3.6；已推送提交 6d4bb4c6cf1f3fecd108059205316b2f21d0200a。阶段1原型本地提交 808bd19c8b55d8d32d298998eaf5b221f3d406ac。
4. 阶段2提交为5a996dae000c9c12169c1d31012777473d863346。交接时远端 origin/main 仍是上述6d4bb4c，尚未push原型两个阶段。源remote为 git@git.example.invalid:contributors/mddoc.git，访问依赖相应网络和用户已有认证。不要复制私钥或擅自改remote。
5. 换电脑仅拉取当前远端会缺少这两个原型阶段。先请用户决定是否push，或明确授权其他代码传输；不把本地提交等同远端已同步。

## 当前可交付状态

- 独立.NET8 Windows Forms +系统WebView2宿主复用现有编辑器，代码在 prototypes/webview2；正式 src 与 dist 不变。
- 阶段2实验分发包0.2：test-output/webview2/MdDoc-WebView2-Prototype-0.2-Windows-x64.zip。ZIP 8,051,147字节，解压27,204,752字节，468文件逐条核验。SHA-256 e2f7732f2022c483352a4a0b14a8929170f3de86849e0f7ca5a43ed9f85deebf。
- 0.2是阶段分发标签，内部bootstrap仍为Prototype0.1；不要混淆为正式MdDoc版本。0.1实验包保留，正式Electron0.3.6完全保留。
- Debug核心与四格式导出引擎最终回归通过。PDF/PNG长文首尾、公式、Mermaid、表格视觉通过；Word语义与稳定版生成器等价，公式/图表保留源码，图片为alt。Word桌面打开视觉未验收。
- HTML是有损简化导出：固定样式、不保留超链接，图表会省略；仅有可靠TeX annotation才输出公式源码，否则明确占位+警告，不能输出扁平化错误公式。不要称全保真HTML。
- 原生Open/SaveAs/导出文件选择器及HTML警告最终确认仍未验收。测试使用仅Debug双开关、预定合成路径验证引擎，不等于用户原生确认通过。
- 无自动恢复、持久最近文件/偏好、本地文档图片、图片导入、文件拖拽、外链打开。仅用测试副本，不能作为重要文档唯一编辑器。

## 优先续做事项

1. 在新电脑直接用普通Release做原生打开、另存为、PDF/PNG/HTML/Word保存与取消，验证路径、覆盖确认、最后输入、BOM/CRLF、备份、外部冲突。上台电脑CUA有时连已ready且Responding的主窗也不可访问；无WebView探针与Ctrl+O的Open/Cancel曾成功。不要假定是应用必然坏或自动化必然好；记录原生结果，必要时让用户完成唯一确认。
2. 同步真实主版本/分发标签，添加原型独立版本来源，不改正式0.3.6版本。
3. 决定正式目标运行时。.NET8官方支持截止2026-11-10，不适合长期正式部署。测试原型使用现有.NET8，不擅自安装新系统组件；选受支持LTS须与用户确认环境方案。
4. 定位启动慢的阶段：.NET宿主、WebView环境初始化、前端appReady分别打点；先测再优化。当前不是性能已改善的正式替代。
5. 如用户要继续正式迁移，再补恢复/偏好/图片/拖拽与HTML保真，逐项保持现有数据与安全契约。不要为缩小包移除正式能力或弱化CSP/权限。

## 跨电脑环境与路径

- 只要求Windows x64；运行依赖.NET Desktop Runtime8及WebView2 Runtime，构建还需.NET SDK8。已安装runtime不等于已安装SDK。
- 上台电脑工作区在E盘，但新电脑路径必须重新发现；代码路径使用仓库相对位置。不要硬编码盘符、用户名、窗口ID、PID或CDP端口。
- SDK旧默认缓存为 test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe，不能假定新电脑存在。build.ps1和导出测试接受 -Dotnet 绝对路径；Word测试接受 MDDOC_DOTNET 环境变量。明确传入新电脑SDK路径。
- Node/npm依赖按package-lock使用npm ci，从官方源恢复；WebView2与AngleSharp按packages.lock.json locked restore。不得禁TLS校验、使用未知镜像或改系统SDK配置。
- SDK/缓存/程序data/测试文档/截图/构建ZIP都在ignored目录，未纳入Git；新电脑需重建或在用户授权下另行传输实验包。不要复制旧真实data到测试目录。
- 第一次运行SDK之前设置 DOTNET_GENERATE_ASPNET_CERTIFICATE=false、DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1、DOTNET_CLI_TELEMETRY_OPTOUT=1。项目构建/测试入口已设置。上台电脑首启意外生成过未信任localhost证书，用户尚未批准清理；不要在任一电脑自动删除、信任或复制证书。

## 可复现命令

以下先替换 SDK_PATH 为本机.NET SDK8 dotnet.exe绝对路径，并在PowerShell引号内传参。

- npm ci
- npm run build
- npm test
- npm run test:integration （隔离测试数据，不启动其他测量）
- powershell -File prototypes/webview2/build.ps1 -Configuration Debug -Dotnet SDK_PATH
- powershell -File prototypes/webview2/build.ps1 -Configuration Profile -Dotnet SDK_PATH
- powershell -File prototypes/webview2/build.ps1 -Configuration Release -Dotnet SDK_PATH
- powershell -File prototypes/webview2-export-tests/run.ps1 -Dotnet SDK_PATH （55项HTML安全测试）
- 设置 MDDOC_DOTNET=SDK_PATH；node prototypes/webview2/word-test.js （语义等价与13类恶意ZIP）
- node scripts/webview2-benchmark-selftest.js
- 设置 MDDOC_WEBVIEW_EXECUTABLE 为当前仓库 test-output/webview2/Debug/MdDoc.WebView2.Prototype.exe 的绝对路径；node scripts/webview2-regression.js --run --exports
- 先检查PNG首尾和PDF页图，以及真实导出内容，不只检查文件头。
- 性能测量前关闭仅本次测试实例并协调独占；MDDOC_WEBVIEW_EXECUTABLE改为Profile路径，MDDOC_EXECUTABLE指定稳定0.3.6 EXE。node scripts/webview2-benchmark.js --run。两侧真实正文1304×835/DPR1/可见且焦点稳定、同文档哈希和模式；逐采样核对进程覆盖。不符合条件标不可比，不能偷偷删样本。
- powershell -File prototypes/webview2/pack.ps1 （仅原型独立目录；检查它的目标阶段名，禁止覆盖正式dist或旧实验包）
- 普通Release不要设置任何测试自动确认/CDP变量；Debug/Profile绝不可用于真实文档或正常分发。

## 已有证据与性能结论

本机ignored证据可能不会随Git到新电脑，应重跑：最终回归 webview2-regression-1794220524136/report.json；主基准 webview2-benchmark-1794220599159/combined-summary.json；补测 webview2-benchmark-1794221391125/report.json。原18次全部保留，100KiB第一对失焦标无效，单独追加round4一对；20次执行均成功，各场景3对有效，无残留实例。

有效中位数（Electron→Profile，秒/聚合工作集MiB/私有提交MiB）：
- tiny：4.382/1291.4/289.0 → 8.181/620.8/295.9。
- 100KiB：15.530/1755.5/760.6 → 19.217/1111.6/791.1。
- 1MiB源码：6.269/2593.4/1606.5 → 10.351/1696.5/1386.0。

原型启动更慢，tiny/100KiB私有提交略高。聚合工作集含共享页重复计数，私有提交不是私有驻留；Profile为优化测量配置而非普通Release，功能尚不等价；1MiB诊断后取样约40–69秒且内存波动，不是严格稳态。不能宣传全面轻量化或只取工作集宣布胜出。

## 阶段3已生成包

普通Release0.3.0包位于test-output/webview2/MdDoc-WebView2-Prototype-0.3.0-Windows-x64.zip；8,059,254字节，解压27,224,628字节、468文件。SHA256 3fbff1bbc63ccf46e355d74d7861c9610280cbb312226254f3a52aba2650208c。逐条字节与许可证/数据排除核验通过，不含运行时。所有源码/文档变更由父任务本地提交，未push；切换电脑前再次核对最新提交与远端，不依据历史段落假定已同步。

阶段4包已完成：test-output/webview2/MdDoc-WebView2-Prototype-0.4.0-Windows-x64.zip，ZIP 8,064,872字节、解压27,238,828字节、468文件；SHA256 d14ed9143281ec7bbeb7a81429b48dbde0735099d939e57209607a067b6d7e3f。逐文件与许可/数据排除核验通过。0.3.0及旧包保留；当前阶段由父任务本地提交，未来push仍需用户明确要求。

阶段4后续：Markdown拖入为独立未实现项，具体可信File能力方案、未证实边界及dirty文档验收见MARKDOWN-DROP-PLAN.md。先做隔离能力验证，不接受renderer路径字符串。阶段4本地提交的准确哈希用git log -1 --format=%H -- prototypes/webview2/HANDOFF.md查询；本轮仅此前9725b091获授权push，新阶段不自动推送。

## 阶段5 / 0.5.0（记录日期2026-11-09）

新增安全Markdown文件拖入新标签及跨标签SaveAs目标占用保护；不含图片迁移。宿主仅捕获CoreWebView2File.Path，拒绝null/混合非法对象/JSON路径，单次有界令牌先消费再I/O。页面代次与拖入代次分离，被拒导航不会使普通RPC永久挂起；异步响应再次检查页面代次，防止旧请求回到新页面。

纯DropTickets 15项通过。Runtime能力报告test-output/webview2-drop-capability-1794231526549/report.json：CDP native-backed File路径成功；synthetic File被Runtime拒绝；Blob/普通对象/Proxy不产生路径。旧probe的null异常已修，原始失败证据保留。真实原生选择器证据test-output/webview2/drop-native-probe/drop-probe-results.json。

独立正式拖入15项通过：test-output/webview2-drop-1794231954891/report.json。包含最后输入/原盘不写、dirty重复激活、undo/redo、占用SaveAs、逐项失败/混合拒绝、伪造重放、导航后失效、12MiB/20篇/24MiB边界。首次观察最后输入至令牌12.7ms只是单次观测，不是性能保证。最终0.5.0编译后追加回归另列。

未验收：真实Explorer跨窗口物理拖动（当前CUA drag API只有单窗口起止坐标）；恶意本机TOCTOU无保证；尚待补充subframe及拖入后原生关闭取消。不能将原生选择器或CDP拖入称为Explorer手势已通过。下一阶段继续图片安全方案和首次导航成本，参阅独立IMAGE-MIGRATION-PLAN.md。阶段4 30aa8d8已按用户批准push；本阶段暂未commit/push，父线程统一提交。

### 0.5.0 最终构建验收

Debug/Profile/Release锁定依赖构建成功。最终拖入15项：test-output/webview2-drop-1794232142174/report.json；真实等待61005ms后未消费令牌拒绝且原文不变：test-output/webview2-drop-ttl-1794232196815/report.json；核心9项及四格式实际导出通过，PDF/PNG首尾目视通过：test-output/webview2-regression-1794232154411/report.json。所有测试实例已关闭。

仍未验收子frame投递、恶意本机重解析点并发竞态、Explorer跨窗口物理拖动、拖入后原生关闭取消。既有关闭取消测试不能冒充新增拖入场景已验收。无用户原文进入测试包，不包含运行时。

### 阶段5交付核验

0.5.0 ZIP：8,069,764字节，解压27,250,256字节，468文件；SHA256 `9bc733550c09044b38b630a24a20a21a5f9ee028f3dfe43386207298aa91bab4`。全部ZIP文件与Release源逐项SHA256一致；所需许可证齐全，无profile/测试数据/运行时；Release DLL不含测试开关和probe/CDP标记。证据test-output/webview2/package-verification-0.5.0.json。pack.ps1需PowerShell7（pwsh）；Windows PowerShell5.1缺Path.GetRelativePath，首次调用失败未创建ZIP，改用已安装pwsh成功。

父线程稳定Electron基础通过：npm run build、npm test160、integration-1794232373871、document-drop-1794232425124、tabs-undo-1794232427914、performance-budget-1794232436069；日志test-output/webview2-stage5-*.log。这些是稳定前端基线回归，不替代原型拖入/原生确认场景证据。正式dist未覆盖。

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

0.6.0最终包：test-output/webview2/MdDoc-WebView2-Prototype-0.6.0-Windows-x64.zip；8,100,512字节，解压27,324,008字节，468文件；SHA256 a3ccccda2ff4a1ac8968329ef5eec407b3fcaf22b1231eca4b56336cf4b7e207。逐文件SHA256与Release一致，许可证齐全，无profile/测试数据/runtime；Release DLL无测试/CDP/probe标记。核验文件package-verification-0.6.0.json，旧包未覆盖。
