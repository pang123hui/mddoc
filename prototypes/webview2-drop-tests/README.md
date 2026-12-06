# Markdown drop capability and ticket tests

Run from the repository root with an absolute SDK8 path:

powershell -File prototypes/webview2-drop-tests/run.ps1 -Dotnet SDK_PATH

Pure tests cover one-use replay, expiry, generation mismatch consumption, explicit clear, entropy uniqueness, copied input arrays, batch/pending limits, missing/NUL/oversized native paths. They do not establish native File authenticity; the separate Debug capability probe and runtime regression do that.

Capability probe: only Debug plus MDDOC_WEBVIEW_TEST=1 and --test-drop-capability. MDDOC_TEST_DATA must be an isolated writable test directory. Optional MDDOC_WEBVIEW_CDP_PORT supports engineering tests. The probe only observes native object type/path, does not read file contents. It is excluded from Release. Use synthetic files only.

Real native selection on Home returned CoreWebView2File with the selected synthetic path. CDP native-backed drag did likewise. Synthetic File/forged names/path getters were rejected by the runtime; Blob/ordinary objects/Proxy produced null and no path. These results are runtime-specific evidence, not a promise that all future versions behave identically. The production bridge always validates native type, nonempty path, origin and generation, and never uses JSON names/paths as authority.
