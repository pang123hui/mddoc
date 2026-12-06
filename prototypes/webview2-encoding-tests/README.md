# Document encoding boundary tests

Run `run.ps1 -Dotnet <absolute SDK 8 dotnet.exe>`. Outputs stay under test-output/webview2-encoding-tests; SDK certificate generation and telemetry are disabled.

25 checks cover strict UTF-8, LF normalization, preserved CRLF/BOM, exact and over-limit disk size (12 MiB including BOM), post-save host session size (24 MiB excluding BOM), multibyte and surrogate pairs, empty drafts and repeated encoding. The policy counts bytes before expanded output allocation and returns immutable prepared text/bytes; it does not write documents or change their state.

Read checks include exact/over-limit/empty streams, simulated growth and shrinkage, and an actual Windows FileShare.Read fixture demonstrating that a competing normal writer is denied while the stream is held. Simulated stream mutation is not a claim of reproducing all filesystem races. Path/reparse checks remain the host responsibility. Existing final replace concurrency limitations are not eliminated by this change.

Actual old-build save/reopen reproduction and new-build disk/backup/dirty/recovery/multi-tab regressions are separate GUI/host evidence maintained by the independent validation worker. Pure tests are not substitutes for those results.
