## 中文化阶段交接（记录日期 2026-11-10 UTC）

用户已认可现有限额并要求继续后续工作。本次提交完成应用可控弹窗及错误提示中文化，不代表 0.11 的全部原生剪贴板验收完成，也不代表稳定版功能完全对等。单文档 12 MiB、会话 24 MiB 和未访问标签的最终原生粘贴容量验收三项仍未完成；合成逻辑覆盖与历史候选证据不能替代它们。

Office 已观察到真实 CUA Ctrl+V 的中文 12 MiB 拒绝提示，但新加事件监听器晚于应用拦截器，断言未通过，保留 test-output/webview2-office-manual-budget-1794289570955。随后提早安装监听器的页面重载尝试 1794289730796 未完成可靠验收；该路径已从最终 harness 删除。最终 harness 如实记录 CUA 原生按键和 browser-paste 拒绝轨迹，不声称独立采样 isTrusted，并检查精确测试文本长度。最早手工等待 1794282389577 超时，记录保留。

用户之后已关闭上述测试窗口。再次准备测试时，授权只读核对发现剪贴板不再匹配固定合成文字，因此没有继续粘贴。遵循用户继续推进的要求，不再反复请求复制。未重试被拒的 SetClipboardData，未清空或写入剪贴板；进程查询 Get-CimInstance 返回拒绝访问后也未重试或绕过。新待测窗口不自动关闭；测试窗口清理仍由用户确认。

已验证的中文化与自动回归详见 VALIDATION.md 紧随其后的 Office 记录和 LOCALIZATION.md。正式 Electron dist 未替换，无新分发包；中文 Debug/Profile/Release 隔离构建保留在 test-output/webview2-chinese-final-0.11。后续先单独设计即时渲染纯文本粘贴的安全事务与既有 Markdown/链接/图片行为，不将当前未完成的真实输入项抹去。

---

## Office Chinese UI regression checkpoint (recorded 2026-11-10 UTC)

The user subsequently requested all dialogs in Chinese and authorized continuing development, verifying and pushing each completed major stage. This supersedes the earlier stop-after-WIP workflow below, but does not override the clipboard access-denied restriction. The agent must not read, seed, empty or restore the OS clipboard. User-operated copy/paste remains separate from automated tests.

0.11 is still NOT ACCEPTED: final Chinese-build manual paste capacity checks remain pending. No new package, commit or push is claimed by this checkpoint. Existing user test PID 32960 was preserved; its old Debug directory was not rebuilt. The new build uses `build.ps1 -OutputRoot <repo>/test-output/webview2-chinese-final-0.11`; the build script now refuses to overwrite a running output directory.

Completed on Office against the Chinese source:
- Debug/Profile/Release locked builds; Node unit tests 164/164; Chinese UI boundary .NET tests 36/36; localization, menu-selection, bridge-shortcuts, adapt-ui and paste-focus JS contracts.
- Hidden stable Electron integration: test-output/integration-1794281854673. Four exports, immediate close-save, external conflict cancellation and recovered draft save passed; this does not replace prototype evidence.
- Prototype core 9 checks and four actual engine exports: test-output/webview2-regression-1794282100195/report.json.
- Prototype state 7 checks: test-output/webview2-state-home-1794282037326/report.json. Despite the legacy folder prefix, this execution is Office, and the report records the actual computer.
- Prototype shell 12 checks: test-output/webview2-shell-1794282058517/report.json.
- Real native Chinese close/save confirmation, Save As, Open and Word export warning cancellation: test-output/webview2-chinese-dialogs-1794282173186/report.json. CUA observed Chinese titles, content and system buttons on Office and dismissed each with Escape. Each cancellation preserved exact document/host/history state, disk and recovery hashes. The initial harness attempt 1794282128631 failed before any native action because it checked recovery before the timer wrote it; the report is preserved and the harness now waits for persistence.
- Pure .NET clipboard text policy (no OS clipboard access), encoding, session store, drop tickets, image codec, export content, recent document and external-link policy suites passed.

All four prototype regression manifests report unchanged executable/resources. Debug EXE SHA256 ede561e7d9bea875ea31ce53e0c7bcdc76fa8a0ef26892d819ee289b20a92dc8; DLL SHA256 e3d58113303e487ba4657c7d2cde2295749a66d859f730ac12f9a55da02a2c21. Full resource manifests accompany each report. No new comparable performance claim is made with the preserved old window present.

Windows-owned file picker internals/overwrite prompts and MessageBox button language depend on system language. They were Chinese on this Office machine; the app does not alter system language or guarantee every Windows language installation. App-owned text and WebView2 language are Chinese. Further native recovery choices and manual paste acceptance are not covered by the four cancellation cases above.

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

# 独立 WebView2 原型验证（2026-11-09）

本原型不是正式迁移，不能替代 Electron 0.3.6。请仅使用测试副本；无自动恢复。稳定版 app.asar SHA-256 仍为 508d94f2d7e7f3ef91109b3144aef1bd5808035d5a2a98506c351977ca1ee58a。

## 实验包

普通 Release ZIP：test-output/webview2/MdDoc-WebView2-Prototype-0.1-Windows-x64.zip。7,393,859 字节；解压 25,010,475 字节，463 文件逐条核验。SHA-256：9bb5ca80cf9fd6dfa27c319bea213147a85083a7d8e5bd925d9171b569aad319。不含系统 .NET/Desktop 和 WebView2 运行时，不含测试文档或运行数据。由于功能不等价，不能将此作为完整功能版的体积承诺。

## 已验证与限制

Debug/Profile/Release 均编译通过。最终 Debug 合成回归9项通过，证据 test-output/webview2-regression-1794217446592/report.json：callout打开、BOM/CRLF未编辑保存、修改保存/备份、内部导出准备、最后输入立即保存、外部冲突保留磁盘与dirty、安全探测、无renderer异常。内部导出准备不等于文件导出。

原生测试通过取消关闭保留未保存内容、多文档先保存成功后另一文档冲突时状态同步、忙时关闭重试。原生打开/另存为和PDF文件输出未验收：文件选择器无法被自动化可访问性/截图读取，未生成PDF。此为阻塞，不作成功声明。HTML/Word/PNG、图片、拖拽、恢复等明确未支持。普通Release静态不含CDP启用代码，运行时指定测试端口没有监听；因子进程枚举受限，该次未独立验证WebView ready。

Launch.ps1检查已安装.NET成功；通过不存在的dotnet路径模拟缺运行时提示。未卸载系统组件，真实缺.NET apphost提示及缺WebView2环境仍未实机验证。.NET8官方支持截止2026-11-10，正式版本应选择受支持LTS。

## 性能描述性测量

原始证据 test-output/webview2-benchmark-1794217560205/report.json、summary.json、cleanup.json。18/18轮成功，每种文档每个宿主3轮，独立profile，文件SHA一致，两侧可见/DPR1；tiny与100KiB富文本、1MiB源码。进程覆盖核验通过，无测试实例遗留。

下列为启动秒 / 聚合工作集MiB / 私有提交MiB 的三轮中位数：

- tiny：Electron 3.891 / 1299.7 / 298.9；优化Profile 8.943 / 624.1 / 295.8。
- 100KiB：Electron 14.068 / 1757.8 / 757.8；优化Profile 16.916 / 1119.8 / 796.7。
- 1MiB：Electron 5.435 / 2638.1 / 1653.4；优化Profile 9.196 / 1719.0 / 1415.9。

九对因实际内容视口1304×835与1304×861不同而不可直接比较，未计算改善百分比。启动计时含CDP连接与appReady观察，不是冷磁盘首帧；工作集含共享页重复计数，私有提交不是私有驻留。Profile是优化的测试配置，非默认Release，且功能不等价。不能据此承诺启动或内存全面改善；下一步需等功能与视口对齐后再做公平对照。

## 构建副作用

隔离SDK首次编译的默认首启行为生成了一张当前用户My证书库中的localhost开发证书，未加入受信任根，未删除或信任。已报告该副作用，清理需另行批准。后续脚本禁用开发证书生成、首启体验和遥测。没有安装系统运行时或修改稳定版。

既有Electron回归：npm run build、160项npm test及test:integration全部通过（integration-1794218304005）。稳定dist未替换。原型与测试脚本均未提交、未push。


## 阶段2（0.2实验分发，2026-11-09）

本文件上方为阶段1历史，不是当前验收范围。阶段2最终核心+四格式回归 webview2-regression-1794220524136/report.json 通过；PDF/PNG首尾视觉、Word XML及6类危险DOCX真实宿主拒绝通过。HTML保守重建55项纯测试、Word浏览器语义等价及13类恶意ZIP纯测试通过。无可靠TeX annotation的HTML公式明确省略并警告，不能声称全保真。原生文件选择器及警告确认仍未验收，测试固定目标仅覆盖引擎，不覆盖确认。

三配置锁定构建通过；普通Release0.2 ZIP 8,051,147字节、解压27,204,752字节、468文件逐一核验，SHA256 e2f7732f2022c483352a4a0b14a8929170f3de86849e0f7ca5a43ed9f85deebf。旧0.1及正式dist保持不变。

同正文视口1304×835的基准20次完成，各场景3对有效；原始失焦样本保留、单独补一对。主汇总webview2-benchmark-1794220599159/combined-summary.json，补测webview2-benchmark-1794221391125/report.json。真实性能与测量限制见HANDOFF.md，不宣称全面优化。

最终既有Electron npm run build、160项单元及integration-1794221617379全部通过。测试入口已补齐跨电脑SDK参数和禁用首次开发证书生成。项目续做清单、依赖、命令、路径可移植与未push状态详见HANDOFF.md。

## Home 原生验收（2026-11-09）

在 Home 普通 Release 0.2.0（加入恢复模块前的构建）使用真实原生窗口完成 Open、SaveAs、PDF/PNG/HTML/DOCX 保存确认。没有测试自动确认或 renderer 路径参数。原生 AX 字段操作不可靠，截图定位文件名字段后键盘输入和确认成功；这与 Office 上的未验收记录分开。

合成测试目录：test-output/webview2/home-native。测试 #1.md 与首次另存 #2.md 的 SHA256 均为 dabd7a13cb5e25d60e1c54bbc02bb3c896c4eccefa7b68fca62c44921934e7fa，UTF-8 BOM、9个 CRLF 均保留。随后仅副本执行编辑、保存、撤销和再保存。

原生导出 #1：PDF 26506 字节、1页；PNG 15112 字节、1100×800；HTML 1109 字节；DOCX 8148 字节。PDF文本、HTML和Word XML均含 FINAL-HOME-20261109。PDF页图及PNG已人工看图，中文、表格和尾标齐全。Word本次验证到ZIP/XML，不声称Word桌面视觉验收。HTML/Word有损导出警告实际出现并确认。

Open取消、SaveAs取消、HTML警告取消均返回原文档。编辑尾行出现红色覆盖；保存恢复连续绿色；聚焦编辑器撤销后出现红色删除短横，关闭Cancel保留未保存状态，再保存恢复全绿；最后正常关闭窗口。原生测试不代表所有系统/路径/大文件组合已覆盖。

最新恢复/偏好版本随后已编译Debug、Release、Profile，正在独立端到端验证。本段的原生结果不冒称覆盖新版恢复流程。偏好持久化失败时Host不更新已保存状态，但复用前端先乐观更新UI，只显示错误而未回滚，重启会恢复旧值，这是待修限制。

Home 恢复交互补充：合成profile home-recovery-native含普通草稿及空草稿。真实恢复Cancel后进入空会话并正常关闭，读取recovery.json与原fixture一致；重启真实Yes后两篇均为未保存Untitled，当前正文显示灰色连续条及“基准未知”，无可靠保存基准不伪造绿色。随后工具检测用户输入，刷新后用户其他窗口覆盖，前置测试窗口失败，已暂停，不把空标签切换/恢复后保存/No流程列为通过。普通原型测试窗口保留，待合适交互时段继续。

用户批准继续后，已完成上段剩余原生恢复验收：重新定位并恢复最小化的原型窗口，空草稿仍显示dirty及灰色“基准未知”；真实SaveAs保存empty-recovered.md为0字节，连续绿色基准建立。编辑EMPTY-EDIT出现红色覆盖，撤销回空文本后恢复绿色。正文草稿真实SaveAs保存body-recovered.md为40字节，内容读回为UTF-8 BOM + CRLF的原始草稿，全绿；全部保存后recovery.json为documents空数组。另独立home-recovery-no合成profile真实选择No，进入空白新会话，正常退出后快照为空。所有原型窗口均正常关闭，再交接独立偏好/容量及启动阶段测试。此结果替代上段的暂时未完成状态。

## Home阶段3最终构建准备：0.3.0

状态7项报告test-output/webview2-state-home-1794228592188/report.json通过；启动4次报告test-output/webview2-startup-home-1794228640360/report.json。环境约9ms、Ensure263–334ms、导航2.62–3.32s；100KiB导航后ready6.56–7.02s，延后CDP也存在。trace写盘57–275ms、冷暖顺序混杂，仅作为定位依据，不宣称性能优化。后续优先查本地资源加载与前端初始化/渲染。

Version.props现统一0.3.0，Debug/Profile/Release均锁定restore+publish成功，无程序逻辑变更。正式Home dist0.3.2未覆盖。普通Release独立包核验结果将另存package-manifest-0.3.0.json，旧包不覆盖。

0.3.0普通Release包最终核验：MdDoc-WebView2-Prototype-0.3.0-Windows-x64.zip为8,059,254字节，解压27,224,628字节、468文件；SHA256 3fbff1bbc63ccf46e355d74d7861c9610280cbb312226254f3a52aba2650208c。每个ZIP条目与Release源文件逐字节相同，未含profile/恢复/测试数据，许可证、Launch.ps1、中文README及压缩help数据齐全。不含.NET/WebView2运行时。Release程序集不含CDP端口、自动确认和startup trace测试开关字符串；三配置版本来自同一Version.props。旧包和正式dist未覆盖。

最终Home正式源码复验：npm run build、160项npm test、integration-1794228806681全部通过。新阶段仍仅本地提交，不push，正式dist0.3.2未替换。


## 阶段4：0.4.0

最终自动回归：persistence1794230459303六项（含真正pending写失败与UI回滚/告警）、state1794230466632七项、regression1794230474727核心与四导出；PDF/PNG首尾公式图表视觉通过。关闭时recent写失败原生测试在home-close-recent-warning：输入CLOSE-SAVED-RECENT-WARNING，关闭选择Yes并真实SaveAs，出现“Document saved; recent list warning”且明确文档成功/列表失败；点击OK后正常退出，磁盘读回内容一致。

Lute固定hash适配161fixture等价，独立335923序列/28完整差分通过；每次AST walk局部缓存，无跨文档状态。3对reload中位数setRichValue4553→454ms、loadDocument5942→1855ms，证据webview2-frontend-home-1794230631577/three-pair-summary.json。单对新进程11.406→7.347s，报告startup-home-1794230657906和1794230671151；非冷盘/统计，导航仍3.5–3.7s。不能把针对重复标题的收益称为全面性能改善。

Markdown原生文件拖入仍未实现/验收，与图片拖拽分开。版本准备0.4.0，后续包hash独立记录，不覆盖旧包。

0.4.0普通Release最终包：ZIP 8,064,872字节，解压27,238,828字节、468文件，SHA256 d14ed9143281ec7bbeb7a81429b48dbde0735099d939e57209607a067b6d7e3f。每项与Release源文件字节相同，许可证/中文README/Launch齐全，无profile或测试数据、不含运行时；Release DLL无CDP/自动确认/trace开关字符串。Debug/Profile/Release构建成功无警告，单一Version.props为0.4.0。旧包/正式dist未覆盖，未push。

阶段4最终正式源码回归：npm run build、160项npm test及integration-1794230959397全部通过；正式dist未替换。Markdown拖入安全研究已记录在MARKDOWN-DROP-PLAN.md，但该功能未实现/未验收。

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

阶段6最终稳定基线：npm run build、npm test（160通过）、test:integration、test:document-drop、test:tabs-undo、test:performance-budget全部通过。隔离证据：integration-1794234821489、document-drop-1794234875735、tabs-undo-1794234879036、performance-budget-1794234887372；日志test-output/webview2-stage6-*.log。这些是稳定Electron回归，不替代上述原型特定验收。

阶段7最终稳定基线全部通过：npm run build、npm test（160项）、test:integration、test:tabs-undo、test:performance-budget、test:layout。隔离报告integration-1794236571925、tabs-undo-1794236625260、performance-budget-1794236633509、layout-1794236642039；日志test-output/webview2-stage7-*.log。Electron基线不替代上述原型菜单/外链实测。

阶段8最终稳定基线全部通过：npm run build、npm test（160项）、test:integration、test:tabs-undo、test:performance-budget。隔离报告integration-1794237440730、tabs-undo-1794237492892、performance-budget-1794237500998；日志test-output/webview2-stage8-*.log。Electron基线不替代原型EXIF/paste实际像素与状态验证。
