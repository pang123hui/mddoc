# Isolated WebView2 session persistence tests

Run from the repository root:

    powershell -NoProfile -File prototypes/webview2-session-tests/run.ps1 -Dotnet <absolute SDK8 dotnet.exe path>

No third-party packages, GUI, real documents, system installation, or certificate changes are required. The runner disables SDK telemetry, first-run experience, and ASP.NET certificate generation before invoking dotnet. Synthetic evidence stays under ignored `test-output/webview2-session-tests`.

## Host contract

- Open `SessionStore` before creating WebView2, only under the prototype's independent profile. Keep its exclusive lock for the lifetime of that profile. A competing process must fail rather than share the profile.
- Check `HasPendingWrites` at startup and warn that interrupted persistence files remain for manual inspection. No pending file is automatically promoted, overwritten, or deleted.
- Read methods are side-effect free. A corrupt or unsupported file blocks its subsequent writes and clearing; retain it and report the problem. Preferences and recovery are independent.
- Recovery carries text, EOL and BOM only, never a source path. Restore each candidate as a new untitled, dirty document, including empty text. Do not auto-open or overwrite the original file. Obtain the user's recovery/discard decision before replacing a previous session snapshot.
- Save only the current dirty documents. Call `ClearRecoveryAfterResolution` only after every previously retained draft was saved or explicitly discarded. Cancelled close/save must leave recovery intact. It writes an atomic empty snapshot rather than deleting files.
- Catch every persistence exception and distinguish it from document-save success. A document saved successfully but recovery cleanup failed is still saved, with a recovery warning. Never tell the user recovery succeeded before a write returns.
- Prefer bounded debounce for recovery writes. Every write validates the previous snapshot before replacing it, so do not write on every keystroke. Flush the latest accepted text before save/close.

## Bounds and failure policy

Maximum 20 drafts, 12 MiB UTF-8 per draft, 24 MiB UTF-8 total; JSON bytes bounded to allow worst-case escaping. Preferences are capped at 4 KiB and restricted to supported theme, width and font sizes. Unknown/duplicate fields, missing fields, invalid types, unsupported versions, and invalid Unicode are rejected as a complete snapshot, never partially restored.

Writes create a fixed `.pending` file with exclusive access, flush to disk, and atomically replace/move. A crash or write failure can leave at most one pending file per kind; it blocks further writes and is retained for manual inspection. This is intentionally conservative and does not guarantee recovery of every last keystroke or storage-device power-loss durability.

Local fixed-drive paths only; existing reparse points in the profile path/ancestors/files are rejected, including junctions. Checks are repeated before replacement. This is not a security boundary against a malicious process running as the same user concurrently changing filesystem metadata. Tests cover static junction refusal, exclusive locking, malformed snapshots, size limits, interrupted writes, locked destinations, and exact text/BOM/EOL round trips.
