# Native menu transaction regression

Run only after the user explicitly approves temporary clipboard replacement and an exclusive GUI slot is assigned. This test uses synthetic text and can overwrite the system clipboard. Never read, save, or restore its previous contents. First write a synthetic sentinel through the approved operator/helper, read only subsequent test values, and leave a synthetic marker when finished.

Preparation / syntax only:

    node --check scripts/webview2-menu-transaction.js
    node scripts/webview2-menu-transaction.js

After approval, set MDDOC_WEBVIEW_EXECUTABLE to the isolated Debug prototype and run:

    node scripts/webview2-menu-transaction.js --run --clipboard-approved

The script launches its own synthetic document/profile under test-output. It does not invoke OS clipboard APIs or CDP cut. For each stage, pending.json provides the spawned PID, native menu action, expected-text file, and acknowledgment path. A separate authorized CUA operator must actually click the native Edit menu action and capture only the resulting synthetic clipboard text into a separate observed file. Do not create observed data by copying the expected file.

Acknowledgment JSON: nativeMenu=true, syntheticOnly=true, clipboardTextPath pointing to the observed UTF-8 file, locked matching pending.json, and errorDialog=true for rejection scenarios. For a locked-clipboard scenario, hold the clipboard before the native Cut click, inspect/dismiss the actual error, release the lock, then verify that the synthetic sentinel survived. Clipboard lock helper source/build instructions must accompany any standalone reproduction; an ignored precompiled probe executable alone is not reproducible.

The runner checks source/IR/search isolation, exact Unicode output, backward emoji selection, one owned undo/redo step, native search undo, NUL rejection, lock failure and 1 MiB nontruncation. Renderer stale-token checks are separately labeled and do not stand in for native authorization. Reported memory is before/after process-tree sampling, not peak. Renderer collect/commit timing excludes the native clipboard write; coordination elapsed time includes human/CUA delay and is not product latency.

No Paste support or old Ctrl+X safety is implied. End-of-test cleanup closes only the spawned test process tree. The operator must leave a synthetic clipboard marker.
