# Paste transaction pure tests

This project links only `../webview2/PasteTransactionCore.cs`. It has no package dependencies, UI, browser, clipboard, networking, document filesystem operations or production IPC registration. `NuGet.Config` clears package sources. Its only file operations produce an isolated test report and read these synthetic-test source files for hashes.

From the repository root in PowerShell:

```powershell
./prototypes/webview2-paste-transaction-tests/run.ps1
```

The default SDK is the repository's already-installed `test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe`. To use another installed .NET 8 SDK or isolate another run:

```powershell
./prototypes/webview2-paste-transaction-tests/run.ps1 -Dotnet 'C:/path/to/dotnet.exe' -OutputRoot 'E:/path/to/isolated/test-output'
```

No SDK or system component is installed. The default report is `test-output/webview2-paste-transaction-tests/report.json`; it includes the runtime, test results, assertion count and SHA-256 hashes of the tested source files. Build treats compiler warnings as errors.

The report also includes deterministic strict-UTF-8 validation work for 32 small edits in full 24 MiB ASCII and CJK sessions. It executes the former whole-document budget traversal and compares its validated code-unit count with the cached host model. This is a scan-work regression, not a timing, allocation, retained-memory or full-product performance claim. Saved baseline storage is unchanged.

See `../webview2/IR-PASTE-TRANSACTION-CORE.md` for API scope, precise retention limits and remaining integration risks. Successful tests prove only the pure in-memory host model. They do not establish DOM atomicity, durable recovery, a transport coordinator, clipboard fidelity or editor Undo/Redo correctness.
