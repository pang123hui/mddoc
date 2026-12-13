# Keyboard plain-text Paste validation plan

Prepared fixtures: `webview2-keyboard-paste-fixtures.js`. Running that module only checks the fixture oracle. It does not open windows or read/write the clipboard.

## Real system-input layer

Run only after the implementation owner hands over a frozen Debug build and exclusive GUI time. The user-approved helper first replaces the clipboard with synthetic test data. Never read, retain, or restore the previous clipboard. A CUA operator presses the requested real Ctrl+V or Shift+Insert once. No native-menu substitution and no CDP key claimed as native input.

First prove source Ctrl+V and search Shift+Insert routing. Then cover both shortcuts in both targets. Record `isTrusted`, clipboard MIME type names only, target/focus, commit count and state hashes. Match the actual resulting text, one source-history Undo/Redo, or native search Undo with document history unchanged. Verify disk bytes and assets remain unchanged. The helper finishes with a synthetic completion marker.

Repeat budget rejection for 12 MiB document and 24 MiB session, including a nonempty host tab never hydrated in renderer sessions. Rejection must preserve text, selection where promised, history, dirty state, disk and recovery. Preserve all failed and partial reports. A helper sentinel match alone does not establish that a Paste occurred.

## Synthetic event layer

Use local DataTransfer and ClipboardEvent objects only, with no OS clipboard access. Label every result synthetic. Check Unicode/emoji, backwards selection, whitespace, insertion and empty payload. Exercise busy/loading, readonly/disabled source, wrong focus, hidden source, help-dialog and outside-editor targets.

Mixed text/plain with HTML, RTF, files or image MIME must not enter the new plain-text transaction. Observe transaction calls separately from the existing format route. A synthetic event lacking the browser's native default cannot prove successful native rich/image insertion; do not claim that coverage. Do not make a real network request or use remote image fixtures.

## Required evidence

Bind executable, DLL and UI resource hashes with final-run. Record requested/completed/omitted stages and exact pending/ack action. Large text evidence uses lengths and SHA256 rather than huge report payloads. No release equivalence claim until the final frozen build is tested. Native rich paste remains outside this phase unless separately implemented and approved.
