# Real C#/JavaScript paste wire tests

Recorded 2026-11-10 UTC. This is an isolated, unintegrated test harness. It links the existing `../webview2/PasteTransactionCore.cs` into a .NET console process and loads the existing `../webview2/paste-transaction-coordinator.js` from Node. Neither implementation is copied or changed.

## Run offline

From the repository root in PowerShell:

```powershell
./prototypes/webview2-paste-wire-tests/run.ps1
```

The runner uses the already-installed `test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe`, Node and no npm/NuGet packages. NuGet sources are cleared. No SDK/component is installed and no network is required. Alternative installed SDK and output paths can be supplied with `-Dotnet` and `-OutputRoot`.

Build intermediates, assembly and the report default to the ignored `test-output/webview2-paste-wire-tests/` directory. Compiler warnings are errors. The runner starts only its own hidden console child process, closes stdin on completion and terminates that owned child only if graceful cleanup times out. It never starts MdDoc, Electron, WebView2 or a browser.

The generated `report.json` records test names, pass/fail, assertion counts, runtime, source/assembly SHA-256, clean child exits, synthetic request/reply transcripts and fault delivery evidence. The latest report, not a historical count in documentation, is authoritative.

## Narrow test protocol

Each UTF-8 JSON record ends in one LF on both platforms. The inclusive maximum is 65,536 encoded bytes excluding LF. C# bounds input before parsing, drains an oversized line, validates strict UTF-8, rejects duplicate fields recursively and limits JSON depth to 16. This small harness limit does **not** establish the product's 12/24 MiB text capacity.

Request envelopes are exactly `RequestId`, `Kind`, `Payload`. Response envelopes are exactly `RequestId`, `Kind`, `Reply`, `ProtocolError`. Field names are case-sensitive PascalCase. Kinds intentionally use the coordinator's existing lowercase `prepare`, `commit`, `status`, `cancel` names.

- Positive request IDs correlate one transport request; they are not authorization or replay protection.
- Actual core transaction replies use `State`, `Token`, `CandidateId`, `Error`, `Receipt`, including explicit nulls. States serialize as exact enum names: Prepared, Committed, Cancelled, Expired, Rejected, Unknown. Numeric, numeric-string, differently cased and unknown enums are rejected by the isolated codec checks.
- All counters use nonnegative JavaScript safe integers. ContentRevision and SessionRevision must leave space for their next increment. C# outbound `long` values are checked before serialization; unsupported representations are rejected, never rounded or converted silently.
- Prepare contains the exact existing PasteVersion and PasteCandidate fields. Receipt fields are the exact existing seven-field schema. No serializer naming policy implicitly changes the contract.
- ProtocolError is a transport/codec failure, never a fabricated core Rejected reply. Error envelopes do not echo unknown/unbounded Kind values. A serialization failure returns a small null-Kind envelope. This is not rollback: a host operation can already have occurred before its response cannot be delivered.
- JS validates JSON-only outbound values and checks response shapes, state names and safe integers. Replies come from this owned C# serializer. Its JSON.parse decoder does **not** detect duplicate response keys in hostile input; this is not a production parser/security claim. The C# request parser does reject duplicates.

Trusted fixture commands `reset`, `snapshot`, `change`, `invalidate` and `advance` create only synthetic in-memory documents and control the injected monotonic test clock. `probeVersion` and `codecSelfTest` test serialization limits separately. These commands must not be exposed as a product API. No user documents, filesystem paths, clipboard contents or credentials enter the protocol.

## What is exercised

Primary successful and faulted transaction responses come only from real core methods over an OS pipe. The fault transport can hold an unsent request, delay/drop a received real response, or release real responses in a different order. It never synthesizes Prepared/Committed/Cancelled/Expired/Rejected/Unknown replies for those scenarios.

Coverage includes:

- Prepare without host mutation, immutable captured candidates, Unicode/BOM/combining characters/CRLF preservation and strict UTF-8 counts.
- Actual commit/status/cancel and duplicate host commit receipts, exactly one host paste application and one synchronous coordinator apply.
- Lost commit response, same-token status recovery and late duplicate receipts without a new prepare or commit.
- A real Prepared status captured before a held commit reaches the core, delivered both before and after the later Committed reply.
- Cancellation before a delayed prepare reply, prepare timeout cleanup, lost cancel response and cancel after commit.
- Actual host version changes, rejected stale flushes, local input before/after commit and synchronous apply failure.
- Exact 30-second prepared expiry, 120-second terminal eviction, Unknown with no automatic repaste and late receipt retention without unsafe apply.
- Safe numeric boundaries and overflow rejection, exact field/case/null handling, malformed Unicode/JSON, duplicate input properties, bounded lines and stream recovery.
- Unbounded Kind error regression, JSON Unicode escaping expansion, inclusive exact-limit input and output frames, and invalid request-ID normalization.

Negative codec-only tests intentionally mutate captured real envelopes or serialize isolated values. They are labeled separately and do not establish successful transactions near the maximum integer: a deliberately extreme version crosses the wire intact and is rejected as stale by the real core.

## Review corrections

The first 19-group run passed, but independent review found two untested harness defects: an oversized unknown Kind could overflow the error response and crash the host, and Windows CRLF made an exact-limit JSON reply exceed the receiver's pre-LF limit. Known-kind validation, a minimal fallback envelope, explicit LF and regression cases address these. Review also identified an invalid zero request-ID echo and a Unicode probe that failed on an extra field before Unicode decoding; both were corrected rather than counting unrelated rejection as coverage.

## Explicit limits

This proves a synthetic process-wire contract, not product integration. There is no DOM, browser history/Undo/Redo, system clipboard, IPC sender/frame/origin authentication, user-gesture proof, editor selection adapter, actual recovery writer, durable commit, process-restart reconciliation or real local-input resynchronization. The apply callback edits only a synthetic JS string. Faults are deterministic test scheduling, not actual network/browser delivery.

A successful reply does not make host state and renderer application atomic. Unknown is not proof that a commit did not happen. The existing no-replay/resynchronization rules remain mandatory. Existing core/coordinator unit suites and product release checks remain separate; this harness does not run product integration/packaging or claim their success.