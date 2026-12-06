# Isolated IR candidate application and app history

Recorded 2026-11-10 UTC. This is an **unintegrated experiment**, not a product paste handler. `ir-paste-application.js` installs no listener or IPC route. The test runner injects it into its own hidden Electron instance, with isolated synthetic files and data. Product `src/`, Electron/WebView2 paste paths, native clipboard and `dist/` are unchanged.

## Run

From the repository root in PowerShell:

```powershell
./prototypes/webview2/run-ir-paste-application.ps1
```

The wrapper rebuilds the existing C# wire harness offline using the already-installed .NET 8 SDK, runs its independent wire tests, then runs `ir-paste-application-test.js`. It installs nothing. Supply `-Dotnet` to use another already-installed SDK. Reports, synthetic Markdown fixtures and the isolated Electron recovery file go under ignored `test-output/ir-paste-application-<timestamp>/`.

The JavaScript runner can also be called directly when the wire assembly has already been rebuilt. It records SHA-256 for the actual Vditor/Lute bundle, app renderer/history, candidate, coordinator, adapter, runner and C# assembly/core. An old assembly is not proved current merely by its path; use the wrapper for a reproducible run.

Only the test's own hidden Electron and hidden pipe-connected C# child are started and closed. No system clipboard API, process-command-line enumeration, visible window or user document is used. The stable-paste oracle dispatches a synthetic `ClipboardEvent` with a new in-memory `DataTransfer`; this does not read or write the OS clipboard.

## What actually runs

1. Open a new synthetic Markdown fixture through the existing Electron app, retaining its real clean baseline and real per-document history. No fake baseline/history is substituted for successful lifecycle tests.
2. Build a candidate using the existing `MdDocIRPasteCandidate.prepare` and the installed locked Vditor/Lute. Compare a separate stable-paste execution with the same fixture/input.
3. Send the candidate through the unchanged coordinator, test-only Playwright binding, existing bounded JSON-line codec and actual `PasteTransactionCore`. Prepare/commit/status responses are real core responses, not fabricated receipts.
4. On a valid committed reply, synchronously replace the live IR with the prepared detached nodes, position the exact prepared caret and call the actual app `captureEdit`. Selection snapshots use the existing `captureSelection`; app Undo/Redo call the unchanged `historyStep`, which rebuilds Vditor and runs the normal Electron `flush`.
5. Check final Markdown and exact selection paths/offsets against the stable oracle, one history entry, one Undo back to the original Markdown/selection, one Redo back to the applied Markdown/selection and no second Redo. Check dirty state, Electron host text and real C# content/recovery/application counts.

The runtime supplies editor/session/document identity, view revisions, tabs and app history bindings. These are explicit trusted **test adapter** inputs, not a production lifecycle/version bridge. In particular, generation, epoch and IME are fixture-controlled observations. Tests of real selection changes, app document creation and source-mode switching are distinguished from injected counter/IME changes. ABA detection still requires the caller to advance epoch; equal values alone do not prove no intervening interaction.

## Deliberately narrow ownership

The adapter owns only candidates in the existing plain-paragraph subset that change Markdown and have forward/collapsed selections and sufficient current history capacity. It passes unsupported formats/context, conversion scope, reverse selection, no-text-change inputs and history-cap cases through **before ownership**. It does not dispatch a fallback event itself.

Supported-context safety failures, including invalid Unicode/NUL, document/session budgets and invalid/inconsistent snapshots, are `rejected`, not `passThrough`. Unknown candidate failure reasons fail closed. These statuses are only an experimental routing contract because no product listener consumes them.

Current history intentionally records nothing when Markdown is unchanged. Empty/whitespace paste can collapse a selection without changing text, so this experiment does not pretend it creates one undo entry. Current app history stores ordered Range endpoints and restores via `addRange`, losing reverse anchor/focus direction. A separate real stable-paste/Undo test demonstrates that limitation; reverse selections are excluded from application rather than normalizing expected results.

History entries can be trimmed at entry/byte capacity. Before ownership, the adapter uses the actual `MdDocHistory.change` plus the current history entry-size rule to conservatively exclude cases that could trim history. Both a full 200-entry history and a single retained entry exceeding the real byte cap are exercised using the actual history API. No limits are raised or old entries deleted to pass the test.

## Stale views and failures

The coordinator checks its immutable view before commit and before apply. The adapter separately checks exact editor/root/session/history identities, selection node identities, document/version/view values, complete IR/Markdown, history stats and the supplied tab snapshot. Same-HTML node replacement therefore cannot pass merely because strings/selection paths match. Detached candidate parsing/caret validation precede the last live-state check and synchronous mutation.

The runner's binding clears the existing app changed timer and Vditor process timer immediately before mutation and invalidates serialization cache. A pending-callback case then waits beyond the normal timers, checks no second history entry, flushes through the existing app and verifies the synthetic Electron draft file. This is not a general scheduler-quiescence proof or durable C# recovery proof.

Application is attempted once. Failures retain the exact phase (`staging`, `dom-write`, `selection` or `history`) and reason. There is no rollback, automatic flush, retry or replay. A deliberately throwing replacement **after** the native replacement demonstrates partial state: the new DOM exists while history still has the old Markdown. The old snapshot is not written back. The owner must reconcile this state explicitly. A local edit made after C# commit but before reply delivery is likewise preserved, while the coordinator reports `needs-resync`.

## Proven boundary, not cross-host Undo

The C# host and the Electron app host are independent. The initial candidate commits to C# and applies to real app history, but app `historyStep` synchronizes only the existing Electron host. After app Undo, the test explicitly confirms Electron and editor contain the original text while the independent C# core still contains the committed text and receipt. Redo aligns the text again without another C# paste application.

This mismatch is an **integration blocker**, not a passing cross-host undo claim. There is no history-to-C# version bridge, production interaction wiring, resynchronization UI or conflict-safe repair. Host commit and DOM/history application are not atomic. C# recovery revisions are in-memory counters, separate from the tested Electron recovery file.

The reused wire codec allows only 65,536 UTF-8 bytes per frame (excluding LF). This chained runner uses small inputs and cannot establish the candidate's entire 128 KiB input range or end-to-end 12/24 MiB document/session capacity. Independent rejected-budget fixtures use supplied synthetic tab manifests and do not cross that wire. There is no security/authentication, user-gesture, native clipboard, real WebView2, visual/viewport, peak-memory or synchronous-deadline acceptance claim.

## Validation record

The final report is authoritative for pass/fail and source hashes. The bounded matrix contains 32 groups: eight exact successful app Undo/Redo cases; seven unowned/rejected inputs; a reverse-selection history limitation demonstration; entry/byte history-cap guards; document/session budget rejection; seven stale-view cancellations; same-HTML node replacement; local typing during held commit reply; pre/post DOM-write failures; and pending callbacks with synthetic recovery.

The wrapper run completed with 32/32 application groups passed, zero unexpected network attempts or uncaught renderer errors, and a clean C# child exit. Its prerequisite wire suite passed 20 groups / 305 assertions; the offline build had zero warnings/errors. Application report: `test-output/ir-paste-application-1794306409253/report.json`. Both JavaScript files also passed `node --check`; `git diff --check` passed. Test processes were closed before the separate performance work.

During development, the first lifecycle run exposed an invalid fixture clean baseline (the renderer was manually marked clean while the host still had welcome text). The fixture was corrected to open actual synthetic files through the app. A later byte-cap fixture initially left only a 1.2 MB entry after legitimate history trimming, below the 2 MiB limit; the fixture size was corrected to exceed the real cap. Neither failure was hidden by relaxing assertions or modifying product history.

Independent candidate/core/coordinator/wire suites and product integration/release checks remain separate. This milestone does not package, publish, migrate product behavior or justify continuing migration without the separate performance comparison.
