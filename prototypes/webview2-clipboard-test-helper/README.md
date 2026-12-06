# Synthetic clipboard test helper

Test-only Windows CLI. Not linked into MdDoc. Build creates no GUI and does not touch the clipboard. All operation commands require `--clipboard-approved`, which is only appropriate after explicit permission to replace the clipboard with synthetic data. Never read/save the old user clipboard. One coordinator owns all clipboard operations.

## Build and run

`./build.ps1 -Dotnet <existing SDK dotnet.exe>` uses isolated CLI home/output, disables telemetry/first-run/certificate generation, and has no package sources/dependencies. It builds and runs only a no-clipboard constants self-test. Runtime operations have NOT been exercised by this build; the GUI validation operator owns them.

Use existing dotnet.exe with `test-output/webview2-clipboard-test-helper/bin/Release/net8.0-windows/ClipboardTestHelper.dll`, or run.ps1 with the same SDK path and remaining command arguments. Paths below are relative to repository root; expected/output arguments must be absolute paths inside test-output. No reparse ancestors/files are accepted.

- `--clipboard-approved seed`: overwrite with `MDDOC SYNTHETIC CLIPBOARD PROBE`, then create a fresh session identifier, timestamp and sequence marker. No prior clipboard read. A failed seed invalidates the previous marker. Each test stage should seed anew.
- `--clipboard-approved read --expect-file <synthetic expected.txt> --output <fresh observed.txt>`: require seed less than 15 minutes old, read current clipboard text, compare ordinal exact against synthetic fixture, and write the ACTUAL read value only on equality. No unknown value is printed/persisted on mismatch. Evidence output must not already exist. stdout includes only byte length, SHA256 and path, never content. Maximum expected/output is 4 MiB UTF-8. The expected file is an assertion, not evidence; independent script comparisons use the actual observed file.
- `--clipboard-approved read --expect-sentinel --output <fresh observed.txt>`: same, expecting the fixed seed sentinel, for rejected/locked operations.
- `--clipboard-approved hold --seconds 3`: after seed, acquire Win32 OpenClipboard with at most 10 attempts/50ms gaps. Default hold is 3 seconds; explicit 1..60 seconds accepted only for coordinated GUI stages. A singleton mutex prevents competing helpers. After acquisition create `test-output/webview2-clipboard-test-helper/state/ready.json` and print held=true, PID, random token, expiry. Wait for token-matching `state/release` or expiry. Finally CloseClipboard; OS also releases on process termination. No data is read or written while holding the lock. No unlimited wait.
- `--clipboard-approved release`: read active ready token and write the matching release request. Holder polls every 50ms. Request acceptance is not proof of release: wait for holder exit or its released=true output. Stale ready/release files are reset by next holder after obtaining singleton mutex.
- `--clipboard-approved finish`: write `MDDOC SYNTHETIC CLIPBOARD PROBE COMPLETE`, remove seed permission marker. Always perform at the end, after releasing locks.

Exit codes: 0 success (including a normally expired hold); 2 invalid arguments/path/budget/setup; 3 clipboard busy/unavailable or lock not obtained; 4 current clipboard differs from expected (not exported); 5 missing/expired seed or missing ready state. stdout is JSON. Do not retry a destructive app Cut/Paste when its outcome is uncertain. Seed writes alone use bounded clipboard-contention retries (10 retries/50ms).

The seed marker is test coordination, not a security capability or proof the OS clipboard cannot change. If the user takes control, stop. Reads are permitted only within the explicitly approved synthetic test session; compare-before-export prevents recording unexpected text, but clipboard API necessarily reads current text to compare. WinForms GetText can involve OS delayed-rendering behavior; this helper cannot guarantee a hard deadline for that API, so an external test-process timeout is still appropriate. Never use it as a product renderer clipboard interface.

## Fixed negative paste fixtures (explicit operator execution only)

All require --clipboard-approved and overwrite rather than read the previous clipboard:

- `seed-empty`: eagerly allocated CF_UNICODETEXT containing only its UTF-16 NUL terminator (2 bytes). This is not an absent format.
- `seed-nontext`: empties clipboard, supplies only registered custom format `MdDoc.Synthetic.NonText.TestOnly.v1` with eight fixed bytes `MDDOCTST`, no CF_UNICODETEXT.
- `seed-oversize`: eagerly allocated CF_UNICODETEXT of exactly 24 MiB + 4 bytes: repeated UTF-16 A characters and final NUL. This exceeds NativeClipboardText's 24 MiB + 2 GlobalSize budget. No arbitrary input/payload option exists.

These use a message-only invisible owner and movable zero-initialized HGLOBAL, transfer ownership only after successful SetClipboardData, and CloseClipboard/GlobalFree/DestroyHandle in finally. They do not install components or alter security settings. Allocation is completed before opening/emptying the clipboard, limiting the lock duration. A failure after EmptyClipboard can leave an empty clipboard; report failure and finish rather than claiming the fixture exists.

`verify-seed` requires a fresh successful seed and compares only GetClipboardSequenceNumber against the recorded sequence. It prints sequenceUnchanged, mode, contentRead=false, contentVerified=false. Sequence mismatch returns 4 without reading any content. This is coordination evidence, not independent validation of clipboard format/payload or a race-free proof. Pair successful seed metadata/unchanged sequence with the application's observed no-mutation/error result. Do not describe this as content verification.

The ordinary `read` command refuses these special seeded sessions (exit 5), even for empty data, so it never calls GetText on the oversized fixture. Return to ordinary tests with a fresh `seed`. End with `finish`, leaving the fixed synthetic COMPLETE text.

The build self-test now also checks fixed fixture sizes and the oversize threshold, with no clipboard/native-window API calls. Actual negative fixture commands must be exercised only by the GUI test coordinator, not concurrently with other clipboard tests.

## Verifiable nonzero-window hold (replaces the ambiguous NULL fixture)

`hold` now creates a message-only NativeWindow and passes its nonzero Handle to OpenClipboard. Ready JSON includes hwnd, tid, pid, openClipboardWindow, identityMatches and token. Before ready, every 50ms during the hold, and immediately before normal release, GetOpenClipboardWindow plus GetWindowThreadProcessId must match the holder HWND/thread/process. Identity loss prints invalid=true and exits 6; finally still attempts release and removes ready. A successful CloseClipboard is required before released=true. No GUI is shown.

Run a SECOND process with `--clipboard-approved probe-open` (alias `probe-busy`) while ready is valid. This makes exactly one OpenClipboard(NULL) attempt. Success is immediately followed by CloseClipboard; it never requests clipboard data or reads content. JSON includes busy/opened/error/closed, windowBefore/windowAfter and pidBefore/tidBefore. Exit 0 means OpenClipboard failed (busy observation); exit 6 means it opened or close failed. The operator must additionally compare before/after HWND and PID/TID with the live holder ready identity and verify holder has not reported invalid. A zero exit alone could indicate some unrelated blocker and is not sufficient evidence of this fixture.

Only after nonzero-window hold identity AND independent failed OpenClipboard are demonstrated may the application's locked-paste negative test proceed. Keep holder output and expiry evidence for the duration; process alive alone does not prove lock ownership. Sequence/identity are sampled observations, not atomic guarantees covering arbitrary time between samples.

Historical NULL-opener fixture evidence is retained: one Paste read succeeded while that helper process was still running before expiry. Its boolean held/process-lifetime state did not externally prove exclusion. Microsoft documentation does not establish the hypothesized same-NULL cross-process cause; do not assert a Windows root cause or product lock bypass from that result. Official API references: https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-openclipboard and https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getopenclipboardwindow . Earlier failed Cut writes are separate observations, not proof of blocked native reads.

These new native hold/probe commands were compiled but not executed by the helper author. The no-clipboard self-test does not validate OS lock semantics. Runtime execution belongs exclusively to the coordinated test operator.

## Fixed Unicode and whitespace fixtures

`--clipboard-approved seed-unicode` eagerly seeds only CF_UNICODETEXT with the fixed string `MdDoc 中文 😀 café\r\n第二行 🧪` (escape notation: actual CRLF, not literal backslashes). It has 24 UTF-16 code units, 39 UTF-8 bytes, and 50 allocated bytes including UTF-16 NUL.

`--clipboard-approved seed-whitespace` seeds the fixed string ` \t\r\n  \t` (actual tabs/CRLF), seven UTF-16 code units and 16 allocated bytes including NUL. This is distinct from seed-empty, permitting tests of whitespace preservation versus IR's prior no-op semantics.

Both reuse eager HGLOBAL seeding without reading previous clipboard data. Unlike oversized/nontext/empty negative fixtures, these two bounded text modes permit the existing exact `read --expect-file ... --output ...` check. Mismatch content is never exported. No arbitrary input option was added. `finish` is unchanged. The no-clipboard self-test checks exact UTF-16/UTF-8 lengths and all-whitespace classification. Coordinate rebuild after all existing helper processes exit; do not replace the executable during an active lock/test.

## Fixed-seed diagnostic failures

Fixed native seeds (including seed-unicode) now make ONE OpenClipboard attempt; no automatic retry. Their code 3 JSON distinguishes CreateHandle/GlobalAlloc/GlobalLock/RegisterClipboardFormat/OpenClipboard/EmptyClipboard/SetClipboardData and captures GetLastWin32Error immediately before other native metadata calls. Fields include the supplied message-only window, current open-window PID/TID, clipboard owner HWND, opened/emptied/transferred, and a side-effect description. No contents are read or emitted.

An OpenClipboard failure occurs before EmptyClipboard and this attempt has not replaced contents. SetClipboardData failure occurs after successful EmptyClipboard: previous contents may already be gone and no successful synthetic seed marker is created. Cleanup CloseClipboard errors are separately reported; transferred=true means synthetic memory ownership already moved to the OS, not that cleanup succeeded. Do not blindly retry a failed stage or interpret every code 3 as merely a busy lock.

Source inspection confirms fixed seeds already supplied a nonzero message-only owner; NULL+EmptyClipboard is not established as the root cause of the reported code 3. Actual failure stage/error must be observed by the designated test operator. No clipboard action was performed while adding diagnostics. Ordinary seed/finish use their existing WinForms bounded retries; the single-attempt change here applies to fixed native seed modes.
