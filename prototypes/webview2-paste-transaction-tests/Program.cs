using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MdDocPrototype.ExperimentalPaste;

const int M = PasteTransactionCore.MaxDocumentBytes;
var results = new List<object>();
var validationWorkComparisons = new List<object>();
int failures = 0, assertions = 0;
void Check(bool condition, string message)
{
    assertions++;
    if (!condition) throw new Exception(message);
}
void Test(string name, Action action)
{
    try { action(); results.Add(new { name, passed = true }); Console.WriteLine("PASS " + name); }
    catch (Exception error) { failures++; results.Add(new { name, passed = false, error = error.ToString() });
        Console.WriteLine("FAIL " + name + ": " + error.Message); }
}
PasteTransactionCore Fresh(Func<long>? clock = null, string initial = "original")
{
    var core = new PasteTransactionCore(clock);
    Check(core.OpenDocument("A", initial, "synthetic-A.md").Applied, "open synthetic document");
    return core;
}
PasteCandidate Candidate(string text = "pasted") => new(text, "<p>synthetic candidate</p>",
    "{\"before\":{\"anchor\":0,\"focus\":0},\"after\":{\"paragraph\":0,\"nodePath\":[0],\"offset\":6}}");
PasteTransactionReply Prepare(PasteTransactionCore core, PasteCandidate? candidate = null)
{
    var reply = core.Prepare(core.CaptureVersion("A"), candidate ?? Candidate());
    Check(reply.State == PasteTransactionState.Prepared && reply.Token != null && reply.CandidateId != null,
        "transaction prepared: " + reply.Error);
    return reply;
}
PasteTransactionReply Commit(PasteTransactionCore core, PasteTransactionReply prepared) =>
    core.Commit(prepared.Token!, prepared.CandidateId!);
void Unchanged(PasteTransactionCore core, PasteHostSnapshot before, string label) =>
    Check(ReferenceEquals(core.Snapshot, before), label + ": same immutable host state");
void Rejected(PasteTransactionReply result, string reason) =>
    Check(result.State == PasteTransactionState.Rejected && result.Error == reason,
        "expected rejection " + reason + ", got " + result.State + "/" + result.Error);
void CacheConsistent(PasteTransactionCore core, string label)
{
    var snapshot = core.Snapshot;
    long actual = 0, cached = 0;
    foreach (var document in snapshot.Documents.Values) {
        int bytes = new UTF8Encoding(false, true).GetByteCount(document.Text);
        Check(document.Utf8Bytes == bytes, label + ": exact document byte cache");
        actual += bytes; cached += document.Utf8Bytes;
    }
    Check(snapshot.Utf8Bytes == actual && cached == actual, label + ": exact full host aggregate");
}

Test("prepare and snapshots do not mutate host state", () => {
    var core = Fresh(); var before = core.Snapshot; var prepared = Prepare(core);
    Unchanged(core, before, "prepare");
    Check(core.Status(prepared.Token!).State == PasteTransactionState.Prepared, "prepared status");
    Unchanged(core, before, "status");
    bool readOnly = false;
    try { ((IDictionary<string, PasteDocument>)before.Documents).Clear(); }
    catch (NotSupportedException) { readOnly = true; }
    Check(readOnly && core.Snapshot.Documents.Count == 1, "dictionary cannot be mutated through a cast");
    var copy = before.Documents["A"] with { Text = "not host state" };
    Check(copy.Text != core.Snapshot.Documents["A"].Text, "record copy cannot mutate original");
});

Test("commit publishes one revision, dirty and recovery effect", () => {
    var core = Fresh(); var before = core.Snapshot; var prepared = Prepare(core); var reply = Commit(core, prepared);
    var after = core.Snapshot; var document = after.Documents["A"];
    Check(reply.State == PasteTransactionState.Committed && reply.Receipt != null, "committed receipt");
    Check(document.Text == "pasted" && document.SavedText == "original" && document.Dirty, "text and dirty");
    Check(document.ContentRevision == 1 && document.RecoveryRevision == 1 && document.PasteApplications == 1,
        "one document effect");
    Check(after.SessionRevision == before.SessionRevision + 1 && after.RecoveryRevision == 1 && after.PasteApplications == 1,
        "one session effect");
    Check(before.Documents["A"].Text == "original" && !before.Documents["A"].Dirty, "prior snapshot preserved");
    Check(Commit(core, prepared) == reply && core.Status(prepared.Token!) == reply && core.Cancel(prepared.Token!) == reply,
        "duplicate, status and late cancel return same receipt");
    Unchanged(core, after, "duplicate commit");
    Check(core.Retention.PreparedPayloadBytes == 0, "committed candidate payload released");
});

Test("dirty state uses exact saved text and preserves forced dirty", () => {
    var core = Fresh(); var same = Prepare(core, Candidate("original")); Commit(core, same);
    Check(!core.Snapshot.Documents["A"].Dirty && core.Snapshot.RecoveryRevision == 1, "no-op text stays clean, one effect");
    Check(core.ApplyChange(core.CaptureVersion("A"), "edited").Applied && core.Snapshot.Documents["A"].Dirty, "edit dirty");
    Check(core.ApplyChange(core.CaptureVersion("A"), "original").Applied && !core.Snapshot.Documents["A"].Dirty, "reversion clean");
    var forced = new PasteTransactionCore(); Check(forced.OpenDocument("A", "original", forceDirty: true).Applied, "forced open");
    Commit(forced, Prepare(forced, Candidate("original")));
    Check(forced.Snapshot.Documents["A"].Dirty, "forced dirty preserved");
    Check(forced.MarkSaved("A").Applied && !forced.Snapshot.Documents["A"].Dirty, "host saved clears forced dirty");
});

Test("invalid candidates are rejected without host effects", () => {
    var candidates = new[] { Candidate("\ud800"), Candidate("\udc00"), Candidate("a\0b"),
        Candidate() with { Ir = "\ud800" }, Candidate() with { Selection = "\udc00" },
        Candidate() with { Ir = "\0" }, Candidate() with { Selection = "\0" },
        Candidate() with { Markdown = null! }, Candidate() with { Ir = null! }, Candidate() with { Selection = null! } };
    foreach (var candidate in candidates) {
        var core = Fresh(); var before = core.Snapshot;
        Check(core.Prepare(core.CaptureVersion("A"), candidate).State == PasteTransactionState.Rejected, "malformed rejected");
        Unchanged(core, before, "invalid candidate"); Check(core.Retention.PreparedCount == 0, "no invalid ticket retained");
    }
    var empty = Fresh(); Rejected(empty.Prepare(empty.CaptureVersion("A"), null!), "invalid-candidate");
});

Test("strict host text validation rejects invalid open and change", () => {
    var core = new PasteTransactionCore(); var empty = core.Snapshot;
    Check(!core.OpenDocument("A", "\ud800").Applied && !core.OpenDocument("A", "\0").Applied, "invalid opens");
    Unchanged(core, empty, "invalid open");
    Check(core.OpenDocument("A", "original").Applied, "valid open"); var prepared = Prepare(core); var before = core.Snapshot;
    Check(!core.ApplyChange(core.CaptureVersion("A"), "\udc00").Applied, "invalid change");
    Unchanged(core, before, "invalid change");
    Check(Commit(core, prepared).State == PasteTransactionState.Committed, "failed input cannot poison valid transaction");
});

Test("UTF-8 and whitespace are preserved without normalization", () => {
    foreach (string text in new[] { "", " \t\r\n", "中文😀e\u0301\r\nend", "\ufeff" }) {
        var core = Fresh(); Commit(core, Prepare(core, Candidate(text)));
        Check(core.Snapshot.Documents["A"].Text == text, "exact candidate string survives commit");
    }
});

Test("12 MiB final document boundaries use strict actual UTF-8 bytes", () => {
    foreach (int delta in new[] { -1, 0, 1 }) {
        var core = Fresh(); var before = core.Snapshot;
        string text = new string('中', M / 3 - 1) + new string('a', 3 + delta);
        var result = core.Prepare(core.CaptureVersion("A"), new(text, "", ""));
        Check(Encoding.UTF8.GetByteCount(text) == M + delta, "independent byte fixture");
        if (delta > 0) { Rejected(result, "document-budget"); Unchanged(core, before, "over document"); }
        else { Check(result.State == PasteTransactionState.Prepared, "near-limit prepare");
            Check(Commit(core, result).State == PasteTransactionState.Committed, "near-limit commit"); }
    }
});

Test("24 MiB session boundaries include every host document", () => {
    foreach (int delta in new[] { -1, 0, 1 }) {
        var core = new PasteTransactionCore();
        Check(core.OpenDocument("unvisited", new string('a', M)).Applied, "large hidden host document");
        if (delta > 0) Check(core.OpenDocument("unvisited-two", "x").Applied, "one extra hidden byte");
        Check(core.OpenDocument("A", "").Applied, "active blank"); var before = core.Snapshot;
        var result = core.Prepare(core.CaptureVersion("A"), new(new string('a', M + Math.Min(delta, 0)), "", ""));
        if (delta > 0) { Rejected(result, "session-budget"); Unchanged(core, before, "over session"); }
        else Check(Commit(core, result).State == PasteTransactionState.Committed, "near-session-limit commit");
    }
});

Test("host cannot insert an already over-budget document or session", () => {
    var core = Fresh(); var initial = core.Snapshot;
    Check(!core.OpenDocument("too-big", new string('a', M + 1)).Applied, "host document limit");
    Unchanged(core, initial, "oversize open");
    Check(core.OpenDocument("B", new string('a', M)).Applied, "B open");
    Check(core.OpenDocument("C", new string('a', M - "original".Length)).Applied, "exact session open");
    var full = core.Snapshot;
    Check(!core.OpenDocument("D", "x").Applied, "host session limit"); Unchanged(core, full, "full session open");
    Check(!core.ApplyChange(core.CaptureVersion("A"), "originalx").Applied, "host change session limit");
    Unchanged(core, full, "full session change");
});

Test("unvisited growth invalidates prepare and fresh budget rejects", () => {
    var core = new PasteTransactionCore(); Check(core.OpenDocument("B", new string('a', M - 1)).Applied, "B open");
    Check(core.OpenDocument("C", "").Applied && core.OpenDocument("A", "").Applied, "A and C open");
    var prepared = Prepare(core, new(new string('a', M), "", ""));
    Check(core.ApplyChange(core.CaptureVersion("C"), "xx").Applied, "unvisited tab grows by two bytes");
    var grown = core.Snapshot; Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, grown, "stale growth");
    Rejected(core.Prepare(core.CaptureVersion("A"), new(new string('a', M), "", "")), "session-budget");
});

Test("content A to B to A cannot revive an old token or change", () => {
    var core = Fresh(); var old = core.CaptureVersion("A"); var prepared = Prepare(core);
    Check(core.ApplyChange(old, "B").Applied, "first change");
    Check(core.ApplyChange(core.CaptureVersion("A"), "original").Applied, "revert text"); var before = core.Snapshot;
    Rejected(Commit(core, prepared), "stale-version"); Check(!core.ApplyChange(old, "late").Applied, "late old change");
    Unchanged(core, before, "A B A");
});

Test("tab switch A to B to A invalidates original target", () => {
    var core = Fresh(); Check(core.OpenDocument("B", "other").Applied && core.ActivateDocument("A").Applied, "two tabs");
    var prepared = Prepare(core); Check(core.ActivateDocument("B").Applied && core.ActivateDocument("A").Applied, "switch twice");
    var before = core.Snapshot; Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, before, "tab A B A");
});

Test("path A to B to A invalidates original path revision", () => {
    var core = Fresh(); var prepared = Prepare(core);
    Check(core.ChangePath("A", "synthetic-B.md").Applied && core.ChangePath("A", "synthetic-A.md").Applied, "path changes");
    var before = core.Snapshot; Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, before, "path A B A");
});

Test("page navigation and every editor interaction invalidate preparation", () => {
    foreach (string eventName in new[] { "navigate", "selection", "mode", "blur", "IME", "editor-replacement" }) {
        var core = Fresh(); var prepared = Prepare(core);
        if (eventName == "navigate") core.NavigatePage(); else core.InvalidateInteraction();
        var before = core.Snapshot; Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, before, eventName);
    }
});

Test("opening and closing a temporary tab still invalidates session", () => {
    var core = Fresh(); var prepared = Prepare(core);
    Check(core.OpenDocument("B", "").Applied && core.CloseDocument("B").Applied, "open and close");
    var before = core.Snapshot; Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, before, "tab set ABA");
});

Test("close and reopen same id receives a new document generation", () => {
    var core = Fresh(); var version = core.CaptureVersion("A"); var prepared = Prepare(core);
    Check(core.CloseDocument("A").Applied, "close target");
    Rejected(core.Status(prepared.Token!), "stale-document");
    Check(core.OpenDocument("A", "original", "synthetic-A.md").Applied, "reuse external id");
    Check(core.CaptureVersion("A").DocumentGeneration > version.DocumentGeneration, "incarnation advanced");
    var before = core.Snapshot; Check(!core.ApplyChange(version, "late").Applied, "closed old write rejected");
    Check(Commit(core, prepared).State == PasteTransactionState.Rejected, "cannot resurrect rejected ticket");
    Unchanged(core, before, "reopened target");
});

Test("inactive targets, delayed prepare and old saved state are rejected", () => {
    var core = Fresh(); Check(core.OpenDocument("B", "other").Applied, "B active");
    Rejected(core.Prepare(core.CaptureVersion("A"), Candidate()), "inactive-document");
    Check(core.ActivateDocument("A").Applied, "A active"); var old = core.CaptureVersion("A");
    Check(core.MarkSaved("A").Applied, "host save version");
    Rejected(core.Prepare(old, Candidate()), "stale-version");
});

Test("every bound version field is checked independently", () => {
    var core = Fresh(); var expected = core.CaptureVersion("A"); var before = core.Snapshot;
    var versions = new[] { expected with { PageRevision = expected.PageRevision + 1 },
        expected with { DocumentGeneration = expected.DocumentGeneration + 1 },
        expected with { PathRevision = expected.PathRevision + 1 },
        expected with { ContentRevision = expected.ContentRevision + 1 },
        expected with { SessionRevision = expected.SessionRevision + 1 },
        expected with { InteractionRevision = expected.InteractionRevision + 1 } };
    foreach (var version in versions) {
        Rejected(core.Prepare(version, Candidate()), "stale-version");
        Check(!core.ApplyChange(version, "wrong revision").Applied, "old change checks every field");
    }
    Rejected(core.Prepare(expected with { DocumentId = null! }, Candidate()), "stale-document");
    Rejected(core.Prepare(null!, Candidate()), "stale-store");
    Unchanged(core, before, "invalid version fields");
});

Test("two prepared candidates cannot both spend one base revision", () => {
    var core = Fresh(); var first = Prepare(core); var second = Prepare(core, Candidate("second"));
    Check(Commit(core, first).State == PasteTransactionState.Committed, "first commits"); var before = core.Snapshot;
    Rejected(Commit(core, second), "stale-version"); Unchanged(core, before, "second refused");
    Check(core.Retention.PreparedCount == 0 && core.Retention.PreparedPayloadBytes == 0, "both payloads released");
});

Test("candidate markdown, IR and bookmark replacement are impossible", () => {
    foreach (var replacement in new[] { Candidate("replacement"), Candidate() with { Ir = "different IR" },
        Candidate() with { Selection = "different exact bookmark" } }) {
        var core = Fresh(); var first = Prepare(core); var other = Prepare(core, replacement); var before = core.Snapshot;
        Check(first.CandidateId != other.CandidateId, "each artifact field is bound");
        Rejected(core.Commit(first.Token!, other.CandidateId!), "candidate-mismatch");
        Rejected(Commit(core, first), "candidate-mismatch"); Unchanged(core, before, "replacement rejected permanently");
        Check(Commit(core, other).State == PasteTransactionState.Committed, "independently prepared candidate can commit");
    }
});

Test("fingerprints delimit fields and preserve distinct Unicode", () => {
    var core = Fresh();
    var a = Prepare(core, new("a", "bc", "")); var b = Prepare(core, new("ab", "c", ""));
    var c = Prepare(core, new("é", "", "")); var d = Prepare(core, new("e\u0301", "", ""));
    Check(a.CandidateId != b.CandidateId && c.CandidateId != d.CandidateId, "no concatenation or normalization ambiguity");
});

Test("cancel is final and produces no text, dirty or recovery effect", () => {
    var core = Fresh(); var before = core.Snapshot; var prepared = Prepare(core); var cancelled = core.Cancel(prepared.Token!);
    Check(cancelled.State == PasteTransactionState.Cancelled && core.Cancel(prepared.Token!) == cancelled &&
        Commit(core, prepared) == cancelled && core.Status(prepared.Token!) == cancelled, "cancelled remains final");
    Unchanged(core, before, "cancel"); Check(core.Retention.PreparedPayloadBytes == 0, "cancel releases payload");
});

Test("unknown and cross-store tickets cannot execute", () => {
    var core = Fresh(); var before = core.Snapshot;
    foreach (string? token in new[] { "not-a-ticket", new string('x', 1000), null }) {
        Check(core.Status(token!).State == PasteTransactionState.Unknown && core.Cancel(token!).State == PasteTransactionState.Unknown &&
            core.Commit(token!, "anything").State == PasteTransactionState.Unknown, "unknown remains unknown");
    }
    var foreign = Fresh(); var prepared = Prepare(foreign);
    Check(Commit(core, prepared).State == PasteTransactionState.Unknown, "cross-store token rejected");
    Rejected(core.Prepare(foreign.CaptureVersion("A"), Candidate()), "stale-store"); Unchanged(core, before, "foreign state");
});

Test("expiry and terminal retention have exact monotonic boundaries", () => {
    long now = 0; var core = Fresh(() => now); var before = core.Snapshot; var prepared = Prepare(core);
    now = PasteTransactionCore.PreparedLifetimeMs - 1;
    Check(core.Status(prepared.Token!).State == PasteTransactionState.Prepared, "last prepared millisecond");
    now++; var expired = core.Status(prepared.Token!);
    Check(expired.State == PasteTransactionState.Expired && Commit(core, prepared) == expired, "expired at boundary");
    Check(core.Retention.PreparedPayloadBytes == 0, "expiry releases payload");
    now = 0; Check(core.Status(prepared.Token!) == expired, "backwards clock cannot revive");
    now = PasteTransactionCore.PreparedLifetimeMs + PasteTransactionCore.TerminalLifetimeMs - 1;
    Check(core.Status(prepared.Token!) == expired, "last retained terminal millisecond");
    now++; Check(core.Status(prepared.Token!).State == PasteTransactionState.Unknown, "terminal forgotten at boundary");
    Check(Commit(core, prepared).State == PasteTransactionState.Unknown, "forgotten ticket cannot execute");
    Unchanged(core, before, "expiry");
});

Test("lazy expiry does not extend an unobserved terminal lifetime", () => {
    long now = 0; var core = Fresh(() => now); var prepared = Prepare(core);
    now = PasteTransactionCore.PreparedLifetimeMs + PasteTransactionCore.TerminalLifetimeMs;
    Check(core.Status(prepared.Token!).State == PasteTransactionState.Unknown, "already outside bounded observation window");
    Check(core.Retention == new PasteRetention(0, 0, 0), "all lazy retained data released");
});

Test("commit itself expires a token at its deadline", () => {
    long now = 1; var core = Fresh(() => now); var prepared = Prepare(core); var before = core.Snapshot;
    now += PasteTransactionCore.PreparedLifetimeMs;
    Check(Commit(core, prepared).State == PasteTransactionState.Expired, "commit has its own expiry check");
    Unchanged(core, before, "expired direct commit");
    var next = Prepare(core);
    Check(next.Token != prepared.Token && core.Retention.PreparedCount == 1, "expired token is not reused");
});

Test("pending ticket count and aggregate payload retention are bounded", () => {
    var core = Fresh(); var pending = Enumerable.Range(0, 4).Select(_ => Prepare(core)).ToArray(); var before = core.Snapshot;
    Rejected(core.Prepare(core.CaptureVersion("A"), Candidate()), "ticket-capacity"); Unchanged(core, before, "count limit");
    core.Cancel(pending[0].Token!); Prepare(core); Check(core.Retention.PreparedCount == 4, "cancel frees count slot");
    var bytes = Fresh(); var big = new PasteCandidate(new string('a', M), "", "");
    var one = Prepare(bytes, big); Prepare(bytes, big);
    Check(bytes.Retention.PreparedPayloadBytes == 2L * M, "exact payload cap");
    Rejected(bytes.Prepare(bytes.CaptureVersion("A"), Candidate()), "ticket-capacity");
    bytes.Cancel(one.Token!); Prepare(bytes); Check(bytes.Retention.PreparedPayloadBytes <= 2L * M, "release frees byte capacity");
});

Test("terminal eviction is bounded and never turns old tickets into new work", () => {
    var core = Fresh(); var tokens = new HashSet<string>(); PasteTransactionReply? oldest = null;
    for (int i = 0; i <= PasteTransactionCore.MaxTerminalTickets; i++) {
        var prepared = Prepare(core, Candidate(i.ToString())); oldest ??= prepared;
        Check(tokens.Add(prepared.Token!), "token unique for entire store lifetime");
        Check(Commit(core, prepared).State == PasteTransactionState.Committed, "retention fixture commit");
    }
    Check(core.Retention == new PasteRetention(0, PasteTransactionCore.MaxTerminalTickets, 0), "bounded terminal metadata");
    var before = core.Snapshot;
    Check(core.Status(oldest!.Token!).State == PasteTransactionState.Unknown && Commit(core, oldest).State == PasteTransactionState.Unknown,
        "evicted receipt is unknown, never replayed"); Unchanged(core, before, "old token");
});

Test("old change cannot overwrite paste, duplicate receipt cannot overwrite new input", () => {
    var core = Fresh(); var oldChange = core.CaptureVersion("A"); var prepared = Prepare(core); var committed = Commit(core, prepared);
    Check(!core.ApplyChange(oldChange, "old queued flush").Applied, "old queued flush rejected");
    Check(core.ApplyChange(core.CaptureVersion("A"), "newer input").Applied, "new revision input accepted"); var newer = core.Snapshot;
    Check(Commit(core, prepared) == committed && core.Status(prepared.Token!) == committed, "original committed receipt retained");
    Unchanged(core, newer, "duplicate after new input");
    Check(newer.Documents["A"].Text == "newer input" && newer.PasteApplications == 1 && newer.RecoveryRevision == 2,
        "one paste and one later input effect");
});

Test("lost commit response is resolved only by status, not paste replay", () => {
    var core = Fresh(); var prepared = Prepare(core);
    _ = Commit(core, prepared); // Simulated transport drops the response; no DOM/transport is implemented.
    var after = core.Snapshot; var recovered = core.Status(prepared.Token!);
    Check(recovered.State == PasteTransactionState.Committed && recovered.Receipt!.PasteApplications == 1, "status resolves unknown result");
    Unchanged(core, after, "status recovery");
    Rejected(core.Commit(prepared.Token!, "wrong-artifact"), "candidate-mismatch");
    Check(core.Status(prepared.Token!) == recovered, "bad duplicate cannot alter committed terminal outcome");
});

Test("32 concurrent duplicate commits publish exactly once", () => {
    var core = Fresh(); var prepared = Prepare(core); using var start = new ManualResetEventSlim();
    var tasks = Enumerable.Range(0, 32).Select(_ => Task.Run(() => { start.Wait(); return Commit(core, prepared); })).ToArray();
    start.Set(); Task.WaitAll(tasks);
    Check(tasks.All(t => t.Result.State == PasteTransactionState.Committed && t.Result == tasks[0].Result), "same receipt for every duplicate");
    Check(core.Snapshot.PasteApplications == 1 && core.Snapshot.RecoveryRevision == 1 && core.Snapshot.Documents["A"].ContentRevision == 1,
        "one serialized publication");
});

Test("100 commit versus old-input races never overwrite the winner", () => {
    for (int i = 0; i < 100; i++) {
        var core = Fresh(); var version = core.CaptureVersion("A"); var prepared = Prepare(core);
        using var start = new ManualResetEventSlim();
        var paste = Task.Run(() => { start.Wait(); return Commit(core, prepared); });
        var input = Task.Run(() => { start.Wait(); return core.ApplyChange(version, "typing"); });
        start.Set(); Task.WaitAll(paste, input);
        bool pasted = paste.Result.State == PasteTransactionState.Committed;
        Check(pasted != input.Result.Applied, "exactly one versioned writer wins");
        Check(core.Snapshot.Documents["A"].Text == (pasted ? "pasted" : "typing") && core.Snapshot.RecoveryRevision == 1,
            "no second side effect");
    }
});

Test("100 cancel versus commit races have one final outcome", () => {
    for (int i = 0; i < 100; i++) {
        var core = Fresh(); var prepared = Prepare(core); using var start = new ManualResetEventSlim();
        var commit = Task.Run(() => { start.Wait(); return Commit(core, prepared); });
        var cancel = Task.Run(() => { start.Wait(); return core.Cancel(prepared.Token!); });
        start.Set(); Task.WaitAll(commit, cancel);
        Check(commit.Result == cancel.Result, "same terminal result");
        bool committed = commit.Result.State == PasteTransactionState.Committed;
        Check(committed || commit.Result.State == PasteTransactionState.Cancelled, "only allowed winner");
        Check(core.Snapshot.PasteApplications == (committed ? 1 : 0) && core.Snapshot.RecoveryRevision == (committed ? 1 : 0),
            "effects agree with final result");
    }
});

Test("identical change advances version and blocks its own replay", () => {
    var core = Fresh(); var old = core.CaptureVersion("A"); var prepared = Prepare(core);
    Check(core.ApplyChange(old, "original").Applied, "identical valid change accepted"); var before = core.Snapshot;
    Check(!core.ApplyChange(old, "original").Applied, "same expected version cannot replay");
    Rejected(Commit(core, prepared), "stale-version"); Unchanged(core, before, "identical change guard");
});

Test("IR, selection and tab-count limits have exact bounds", () => {
    var core = Fresh();
    var exact = Prepare(core, new("", new string('a', PasteTransactionCore.MaxIrBytes), new string('b', PasteTransactionCore.MaxSelectionBytes)));
    core.Cancel(exact.Token!);
    Rejected(core.Prepare(core.CaptureVersion("A"), Candidate() with { Ir = new string('a', PasteTransactionCore.MaxIrBytes + 1) }), "ir-budget");
    Rejected(core.Prepare(core.CaptureVersion("A"), Candidate() with { Selection = new string('a', PasteTransactionCore.MaxSelectionBytes + 1) }), "selection-budget");
    for (int i = 1; i < PasteTransactionCore.MaxDocuments; i++) Check(core.OpenDocument("tab" + i, "").Applied, "tab accepted");
    var full = core.Snapshot; Check(!core.OpenDocument("one-too-many", "").Applied, "tab cap"); Unchanged(core, full, "tab cap");
});

Test("invalid lifecycle identity does not mutate the model", () => {
    var core = Fresh(); var before = core.Snapshot;
    Check(!core.OpenDocument("", "text").Applied && !core.OpenDocument("A", "text").Applied &&
        !core.OpenDocument("\ud800", "text").Applied, "identity guards");
    Check(!core.ChangePath("A", "bad\0path").Applied && !core.CloseDocument("missing").Applied &&
        !core.ActivateDocument("missing").Applied && !core.MarkSaved("missing").Applied, "lifecycle guards");
    Check(!core.CloseDocument(null!).Applied && !core.ChangePath(null!, null).Applied &&
        !core.MarkSaved(null!).Applied && !core.ActivateDocument(null!).Applied, "null lifecycle identities rejected");
    Unchanged(core, before, "invalid lifecycle");
});

Test("four abandoned interaction tickets do not block a fresh prepare", () => {
    var core = Fresh(); var abandoned = new List<PasteTransactionReply>();
    for (int i = 0; i < 4; i++) { abandoned.Add(Prepare(core)); core.InvalidateInteraction(); }
    // No Status/Cancel/Retention call is allowed to clean up for Prepare in this regression.
    var before = core.Snapshot; var fresh = Prepare(core);
    Unchanged(core, before, "stale cleanup only changes ticket metadata");
    Check(core.Retention.PreparedCount == 1, "only the fresh candidate remains retained");
    foreach (var old in abandoned) Rejected(core.Status(old.Token!), "stale-version");
    Check(Commit(core, fresh).State == PasteTransactionState.Committed, "fresh candidate commits immediately");
});

Test("all lifecycle invalidations release four stale payloads before capacity", () => {
    foreach (string change in new[] { "content", "identical-content", "path-ABA", "tab-ABA", "page", "interaction",
        "open-close", "reopen", "save" }) {
        var core = Fresh(); var abandoned = Enumerable.Range(0, 4).Select(_ => Prepare(core)).ToArray();
        switch (change) {
            case "content": Check(core.ApplyChange(core.CaptureVersion("A"), "new text").Applied, change); break;
            case "identical-content": Check(core.ApplyChange(core.CaptureVersion("A"), "original").Applied, change); break;
            case "path-ABA": core.ChangePath("A", "B.md"); core.ChangePath("A", "synthetic-A.md"); break;
            case "tab-ABA": core.OpenDocument("B", ""); core.ActivateDocument("A"); break;
            case "page": core.NavigatePage(); break;
            case "interaction": core.InvalidateInteraction(); break;
            case "open-close": core.OpenDocument("B", ""); core.CloseDocument("B"); break;
            case "reopen": core.CloseDocument("A"); core.OpenDocument("A", "original"); break;
            case "save": core.MarkSaved("A"); break;
        }
        var before = core.Snapshot; var fresh = Prepare(core);
        Check(core.Retention.PreparedCount == 1, change + ": reclaimed all stale candidates");
        long expectedBytes = Encoding.UTF8.GetByteCount(Candidate().Markdown) + Encoding.UTF8.GetByteCount(Candidate().Ir) +
            Encoding.UTF8.GetByteCount(Candidate().Selection);
        Check(core.Retention.PreparedPayloadBytes == expectedBytes, change + ": exact remaining payload");
        foreach (var old in abandoned) Rejected(Commit(core, old), "stale-version");
        Unchanged(core, before, change + ": stale tickets cannot apply");
        Check(Commit(core, fresh).State == PasteTransactionState.Committed, change + ": capacity available");
    }
});

Test("closed target cleanup preserves stale-document and committed receipts", () => {
    var core = Fresh(); var committed = Commit(core, Prepare(core));
    var pending = Enumerable.Range(0, 4).Select(_ => Prepare(core)).ToArray();
    core.CloseDocument("A"); core.OpenDocument("B", "new target"); var before = core.Snapshot;
    var fresh = core.Prepare(core.CaptureVersion("B"), Candidate());
    Check(fresh.State == PasteTransactionState.Prepared, "closed target candidates cannot occupy capacity");
    foreach (var old in pending) Rejected(core.Status(old.Token!), "stale-document");
    Check(core.Status(committed.Token!) == committed, "committed receipt survives lifecycle cleanup unchanged");
    Unchanged(core, before, "cleanup does not publish host state");
});

Test("byte caches remain exact through every lifecycle and identical/ABA text", () => {
    var core = Fresh(); CacheConsistent(core, "initial");
    var oldSnapshot = core.Snapshot;
    for (int i = 0; i < 100; i++) {
        string text = i % 3 == 0 ? "中文😀\r\n" : i % 3 == 1 ? "original" : "";
        Check(core.ApplyChange(core.CaptureVersion("A"), text).Applied, "replace accepted"); CacheConsistent(core, "replace");
        Check(core.ApplyChange(core.CaptureVersion("A"), text).Applied, "identical accepted"); CacheConsistent(core, "identical");
        core.ChangePath("A", "synthetic-" + i + ".md"); core.MarkSaved("A"); CacheConsistent(core, "path and saved");
        core.OpenDocument("B", "未访问" + i); CacheConsistent(core, "open inactive content");
        core.ActivateDocument("A"); core.NavigatePage(); core.InvalidateInteraction(); CacheConsistent(core, "metadata changes");
        var prepared = Prepare(core, Candidate(i % 2 == 0 ? "original" : "😀"));
        var before = core.Snapshot;
        if (i % 2 == 0) { core.Cancel(prepared.Token!); Unchanged(core, before, "cancel cache unchanged"); }
        else Check(Commit(core, prepared).State == PasteTransactionState.Committed, "paste accepted");
        CacheConsistent(core, "paste or cancel");
        Check(!core.ApplyChange(core.CaptureVersion("A"), "\ud800").Applied, "invalid input refused");
        CacheConsistent(core, "failed change");
        core.CloseDocument("B"); CacheConsistent(core, "close hidden");
    }
    Check(oldSnapshot.Utf8Bytes == 8 && oldSnapshot.Documents["A"].Utf8Bytes == 8, "old snapshot cache remains immutable");
    var forged = core.Snapshot with { Utf8Bytes = 0 };
    var forgedDocument = core.Snapshot.Documents["A"] with { Utf8Bytes = 0 };
    Check(forged != core.Snapshot && forgedDocument != core.Snapshot.Documents["A"], "caller copies cannot replace host counters");
    core.CloseDocument("A"); CacheConsistent(core, "last close"); Check(core.Snapshot.Utf8Bytes == 0, "empty aggregate");
    core.OpenDocument("A", "reopened😀"); CacheConsistent(core, "new generation");
});

Test("byte cache preserves exact near-limit replacement and close capacity", () => {
    var core = new PasteTransactionCore();
    Check(core.OpenDocument("B", new string('中', M / 3)).Applied, "hidden exact limit");
    Check(core.OpenDocument("A", new string('a', M)).Applied, "session exact limit"); CacheConsistent(core, "full session");
    var before = core.Snapshot;
    Check(!core.OpenDocument("C", "x").Applied, "extra byte rejected"); Unchanged(core, before, "rejected cache");
    Check(core.ApplyChange(core.CaptureVersion("A"), new string('a', M - 1)).Applied, "free exactly one byte");
    Check(core.OpenDocument("C", "x").Applied, "one byte reused"); CacheConsistent(core, "exact reuse");
    core.ActivateDocument("A");
    Rejected(core.Prepare(core.CaptureVersion("A"), new(new string('a', M), "", "")), "session-budget");
    core.CloseDocument("C");
    Check(Commit(core, Prepare(core, new(new string('a', M), "", ""))).State == PasteTransactionState.Committed,
        "closed byte available to commit"); CacheConsistent(core, "full committed session");
});

Test("small edits do not revalidate large unvisited ASCII or CJK documents", () => {
    foreach (string kind in new[] { "ASCII", "CJK" }) {
        string Sized(int bytes) => kind == "ASCII" ? new string('a', bytes) :
            new string('中', bytes / 3) + new string('a', bytes % 3);
        var core = new PasteTransactionCore();
        Check(core.OpenDocument("hidden-one", Sized(M)).Applied && core.OpenDocument("hidden-two", Sized(M - 64)).Applied &&
            core.OpenDocument("A", new string('a', 64)).Applied, "24 MiB host fixture");
        var start = core.ValidationWork; long legacyUnits = 0, legacyPasses = 0;
        const int changes = 32;
        var encoder = new UTF8Encoding(false, true);
        for (int i = 0; i < changes; i++) {
            string replacement = new string(i % 2 == 0 ? 'b' : 'a', 64);
            // Execute the former full-document budget traversal as an independent baseline.
            long total = 0;
            foreach (var document in core.Snapshot.Documents.Values) {
                Check(!document.Text.Contains('\0'), "legacy fixture has no NUL");
                int bytes = encoder.GetByteCount(document.Text); legacyUnits += document.Text.Length; legacyPasses++;
                if (document.Id == "A") { bytes = encoder.GetByteCount(replacement); legacyUnits += replacement.Length; legacyPasses++; }
                total += bytes;
            }
            Check(total == PasteTransactionCore.MaxSessionBytes, "independent legacy budget agrees");
            Check(core.ApplyChange(core.CaptureVersion("A"), replacement).Applied, "cached host change accepted");
        }
        var end = core.ValidationWork;
        long currentUnits = end.Utf16CodeUnits - start.Utf16CodeUnits, currentPasses = end.Passes - start.Passes;
        Check(currentPasses == changes && currentUnits == changes * 64L, "only replacement validated once per edit");
        Check(end.BudgetChecks - start.BudgetChecks == changes, "host budget still checked on every edit");
        CacheConsistent(core, kind + " resource fixture");
        validationWorkComparisons.Add(new { kind, changes, hostUtf8Bytes = core.Snapshot.Utf8Bytes,
            legacyValidationPasses = legacyPasses, legacyUtf16CodeUnits = legacyUnits,
            cachedValidationPasses = currentPasses, cachedUtf16CodeUnits = currentUnits,
            note = "Deterministic strict-encoding work only, not elapsed time, allocation or process memory." });
    }
});

Test("prepared immutable payload is validated once and commit only rechecks host budget", () => {
    var core = Fresh(); var candidate = Candidate("中文😀"); var start = core.ValidationWork;
    var prepared = Prepare(core, candidate); var afterPrepare = core.ValidationWork;
    Check(afterPrepare.Passes - start.Passes == 3 && afterPrepare.Utf16CodeUnits - start.Utf16CodeUnits ==
        candidate.Markdown.Length + candidate.Ir.Length + candidate.Selection.Length, "three fields validated exactly once");
    Check(Commit(core, prepared).State == PasteTransactionState.Committed, "prepared commit"); var afterCommit = core.ValidationWork;
    Check(afterCommit.Passes == afterPrepare.Passes && afterCommit.Utf16CodeUnits == afterPrepare.Utf16CodeUnits,
        "immutable prepared payload and existing documents are not re-encoded");
    Check(afterCommit.BudgetChecks == afterPrepare.BudgetChecks + 1, "commit independently checks current full host budget");
    CacheConsistent(core, "committed cached candidate");
});

string[] sourcePaths = { "prototypes/webview2/PasteTransactionCore.cs", "prototypes/webview2-paste-transaction-tests/Program.cs",
    "prototypes/webview2-paste-transaction-tests/PasteTransaction.Tests.csproj", "prototypes/webview2-paste-transaction-tests/run.ps1",
    "prototypes/webview2-paste-transaction-tests/NuGet.Config" };
if (args.Length == 2) {
    var hashes = sourcePaths.ToDictionary(path => path,
        path => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(args[1], path)))));
    var report = new { recordedAtUtc = DateTimeOffset.UtcNow, runtime = Environment.Version.ToString(),
        cases = results.Count, failures, assertions, sourceSha256 = hashes, results, validationWorkComparisons,
        scope = "Unintegrated pure in-memory C# model only. No IPC, clipboard, UI, network, filesystem document I/O, durable recovery or DOM/Undo guarantees." };
    File.WriteAllText(args[0], JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }), new UTF8Encoding(false));
    Console.WriteLine("Report: " + args[0]);
}
Console.WriteLine($"{results.Count - failures}/{results.Count} cases passed; {assertions} assertions; {failures} failures.");
return failures == 0 ? 0 : 1;
