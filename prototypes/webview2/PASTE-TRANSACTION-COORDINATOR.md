# Independent renderer paste transaction coordinator

Recorded 2026-11-10. This is an unintegrated CommonJS experiment, not a product paste handler. It does not load the candidate module, register IPC/events, touch DOM/clipboard, or create timers. Existing paste paths remain unchanged.

## Contract

`create({transport, capture, apply})` creates exactly one transaction instance. `route()` returns `passThrough`, `reject`, or `own` before ownership. Unsupported formats/context pass through; a rejection within supported scope rejects. The caller, not this module, must establish the supported subset and classify candidate failures correctly. There is no fallback or paste replay after ownership.

`capture()` returns JSON-only `epoch`, `editorId`, `documentId`, `documentGeneration`, `revision`, `mode`, `focused`, `ime`, `selection`, `markdown`, and `ir`. All fields are captured immutably and compared exactly. The trusted adapter must advance epoch for every relevant interaction, including ABA changes; values returning to their former state without an epoch advance cannot be detected. This is not a proof of real DOM identity or user gestures.

`start('own', {version, candidate})` sends one prepare. `version` corresponds to C# PasteVersion; `candidate` uses Markdown/Ir/Selection from PasteCandidate. `commit()` sends at most one commit when the captured view is unchanged. `cancel()` before commit cancels the known ticket, or waits for its late prepare reply; after a commit has been sent it queries status only. No automatic new ticket or commit retry exists.

Injected `transport(kind, payload, requestId)` returns a Promise. Kinds are prepare/commit/cancel/status. Replies use PasteTransactionCore record property names (State, Token, CandidateId, Error, Receipt), with State explicitly normalized to enum **names**. There is no wire serializer yet; default numeric C# enum JSON is not accepted. Request IDs correlate transport calls, not authorization. Token/CandidateId are host-returned bindings, not clipboard access or gesture proofs.

All captured PasteVersion counters and renderer epoch/generation/revision must be nonnegative JavaScript safe integers, checked before JSON copying. StoreId and DocumentId must be nonempty strings. Captured ContentRevision and SessionRevision must leave room for an exactly representable successor. A receipt must contain exactly DocumentId, DocumentGeneration, ContentRevision, SessionRevision, RecoveryRevision, PasteApplications and CandidateId: extra or missing fields fail closed, not silently ignored. ContentRevision and SessionRevision must equal their captured values plus one; RecoveryRevision and PasteApplications must be positive safe integers (their old values are not supplied by PasteVersion, so exact increments for those two are not asserted). Receipt comparison uses explicit field values independent of property order. C# long values beyond JavaScript safe range are deliberately unsupported until a future wire-number representation is designed.

`timeout(requestId)` is an explicit injected observation, not a clock or cancellation guarantee. Failed/dropped commit responses yield commit-unknown; `query()` only requests the same token. A Prepared status does not prove an earlier commit cannot still execute. Unknown after terminal eviction requires resynchronization and never authorizes replay. At most 32 requests are retained per coordinator; exhaustion requires resynchronization rather than unbounded polling. Candidate/view retention lasts for the coordinator instance, which the owner must release. No payload or memory bound beyond the existing candidate/host contracts is claimed here.

Committed replies retain the receipt even if local input has changed. In that case state is needs-resync and the coordinator does not overwrite the local buffer. A valid unchanged view permits exactly one synchronous `apply(candidate, beforeView, receipt)` attempt. Only literal true confirms success. False, a throw, or an async/thenable result yields needs-resync, with no retry or rollback. The production adapter must never supply async apply; any side effects inside a misbehaving injected callback cannot be undone by this coordinator. `applyAttempted` and `applied` distinguish those outcomes. Duplicate receipts cannot create a second history application. Conflicting receipts surface needs-resync even after an earlier successful application.

The module does not implement resynchronization, local-input conflict resolution, history, recovery, focus restoration, DOM atomics, request authentication, or host lifecycle/version wiring. In particular, no real adapter may flush stale local text over a committed host receipt. These remain integration blockers, not verified features.

## Deterministic verification

Run from repository root:

```
node --check prototypes/webview2/paste-transaction-coordinator.js
node --check prototypes/webview2/paste-transaction-coordinator-test.js
node prototypes/webview2/paste-transaction-coordinator-test.js
```

Final self-check: 27 groups passed, exit 0. Fake transport controls deferred replies; fake apply records calls. Coverage includes immutable snapshots, 11 view mutations, cancel before/after commit, late prepare cancellation, lost/late/out-of-order responses, same-token querying, Prepared after terminal, duplicate and conflicting receipts, old request timeouts after successful outcomes, postcommit local typing preservation, throwing/unconfirmed apply, terminal eviction Unknown and request retention. Additional revision/schema tests cover replayed/old/skipped/nonfinite/unsafe numbers, increment overflow, exact maximum safe successor, zero recovery/application counters, reordered duplicate fields and extra/missing fields. There is no polling timer, GUI, system clipboard, network, C# process, or product integration in this runner. The coordinator is not yet exercised against the real C# core; shared property names alone do not establish end-to-end compatibility.

The initial 18-group self-check passed; parent review identified missing terminal-order and conflicting-receipt cases. Those were corrected and three regression groups added before the final 21-group rerun. No historical failures or candidate evidence were relabeled. The three final native clipboard capacity checks remain incomplete and are not prerequisites for this independent artifact.

Subsequent independent review reproduced acceptance of stale receipt revisions and zero recovery/application counts, and false conflicts for reordered identical receipt fields. These contract gaps were fixed, with six additional regression groups; the earlier 21-group pass was not evidence against those missing cases.
