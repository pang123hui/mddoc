using System.Buffers.Binary;
using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;

namespace MdDocPrototype.ExperimentalPaste;

// Unintegrated, in-memory experiment. No IPC, DOM, clipboard, filesystem or recovery writer.
// These tickets identify local transactions. They are NOT proof of user input/authorization.
internal sealed record PasteCandidate(string Markdown, string Ir, string Selection);
internal sealed record PasteVersion(string StoreId, long PageRevision, string DocumentId,
    long DocumentGeneration, long PathRevision, long ContentRevision,
    long SessionRevision, long InteractionRevision);
internal sealed record PasteDocument(string Id, long Generation, string? PathIdentity,
    long PathRevision, long ContentRevision, string Text, string SavedText, int Utf8Bytes,
    bool ForceDirty, long RecoveryRevision, long PasteApplications)
{
    internal bool Dirty => ForceDirty || !string.Equals(Text, SavedText, StringComparison.Ordinal);
}
internal sealed record PasteHostSnapshot(long PageRevision, long SessionRevision,
    long InteractionRevision, string? ActiveDocumentId,
    IReadOnlyDictionary<string, PasteDocument> Documents,
    long RecoveryRevision, long PasteApplications, long Utf8Bytes);
internal sealed record PasteCommitReceipt(string DocumentId, long DocumentGeneration,
    long ContentRevision, long SessionRevision, long RecoveryRevision,
    long PasteApplications, string CandidateId);
internal enum PasteTransactionState { Prepared, Committed, Cancelled, Expired, Rejected, Unknown }
internal sealed record PasteTransactionReply(PasteTransactionState State, string? Token = null,
    string? CandidateId = null, string? Error = null, PasteCommitReceipt? Receipt = null);
internal sealed record PasteMutationResult(bool Applied, string? Error = null);
internal sealed record PasteRetention(int PreparedCount, int TerminalCount, long PreparedPayloadBytes);
// Deterministic diagnostic: counts strict UTF-8 validation, not hashing or whole-process work.
internal sealed record PasteValidationWork(long Passes, long Utf16CodeUnits, long BudgetChecks);

internal sealed class PasteTransactionCore
{
    internal const int MaxDocumentBytes = 12 * 1024 * 1024;
    internal const int MaxSessionBytes = 24 * 1024 * 1024;
    internal const int MaxDocuments = 20;
    internal const int MaxIrBytes = 2 * 1024 * 1024;
    internal const int MaxSelectionBytes = 4096;
    internal const int MaxPreparedTickets = 4;
    internal const int MaxPreparedPayloadBytes = 24 * 1024 * 1024;
    internal const int MaxTerminalTickets = 128;
    internal const long PreparedLifetimeMs = 30_000;
    internal const long TerminalLifetimeMs = 120_000;

    static readonly UTF8Encoding StrictUtf8 = new(false, true);
    readonly object gate = new();
    readonly string storeId = Guid.NewGuid().ToString("N");
    readonly Func<long> milliseconds;
    readonly Dictionary<string, Ticket> tickets = new(StringComparer.Ordinal);
    PasteHostSnapshot state = new(1, 1, 1, null,
        Freeze(new Dictionary<string, PasteDocument>(StringComparer.Ordinal)), 0, 0, 0);
    long documentGeneration, ticketSequence, lastTime, retainedPayloadBytes;
    long validationPasses, validatedCodeUnits, budgetChecks;

    readonly record struct CandidateSize(int Markdown, int Ir, int Selection)
    {
        internal long Payload => (long)Markdown + Ir + Selection;
    }

    sealed class Ticket
    {
        internal required PasteVersion Version;
        internal required string Token;
        internal required string CandidateId;
        internal required long CreatedAt;
        internal required long Sequence;
        internal PasteCandidate? Candidate;
        internal int MarkdownBytes;
        internal long PayloadBytes, TerminalAt;
        internal PasteTransactionReply Reply = null!;
    }

    // A trusted monotonic clock is injectable for deterministic pure tests, not caller input.
    internal PasteTransactionCore(Func<long>? monotonicMilliseconds = null)
    {
        var timer = Stopwatch.StartNew();
        milliseconds = monotonicMilliseconds ?? (() => timer.ElapsedMilliseconds);
    }

    internal PasteHostSnapshot Snapshot { get { lock (gate) return state; } }
    internal PasteValidationWork ValidationWork
    {
        get { lock (gate) return new(validationPasses, validatedCodeUnits, budgetChecks); }
    }
    internal PasteVersion CaptureVersion(string documentId)
    {
        lock (gate)
        {
            if (documentId == null || !state.Documents.TryGetValue(documentId, out var document))
                throw new ArgumentException("unknown-document", nameof(documentId));
            return Version(document);
        }
    }

    // Host-owned lifecycle operations. Id/path are opaque identities here, not file capabilities.
    // A real host must validate sender, source and filesystem paths separately before calling.
    internal PasteMutationResult OpenDocument(string id, string text, string? pathIdentity = null,
        bool forceDirty = false)
    {
        lock (gate)
        {
            var error = IdentityError(id, 128) ?? PathError(pathIdentity);
            if (error != null) return new(false, error);
            if (state.Documents.ContainsKey(id)) return new(false, "duplicate-document");
            if (state.Documents.Count >= MaxDocuments) return new(false, "tab-limit");
            error = TextError(text, MaxDocumentBytes, "document-budget", out int bytes);
            if (error != null) return new(false, error);
            error = BudgetError(null, bytes);
            if (error != null) return new(false, error);
            var generation = checked(documentGeneration + 1);
            var document = new PasteDocument(id, generation, pathIdentity, 0, 0, text, text, bytes,
                forceDirty, 0, 0);
            var documents = CopyDocuments();
            documents.Add(id, document);
            var next = state with { Documents = Freeze(documents), ActiveDocumentId = id,
                Utf8Bytes = state.Utf8Bytes + bytes,
                SessionRevision = Next(state.SessionRevision),
                InteractionRevision = Next(state.InteractionRevision) };
            documentGeneration = generation;
            state = next;
            return new(true);
        }
    }

    internal PasteMutationResult CloseDocument(string id)
    {
        lock (gate)
        {
            if (id == null || !state.Documents.ContainsKey(id)) return new(false, "unknown-document");
            var documents = CopyDocuments();
            documents.Remove(id);
            state = state with { Documents = Freeze(documents),
                Utf8Bytes = state.Utf8Bytes - state.Documents[id].Utf8Bytes,
                ActiveDocumentId = state.ActiveDocumentId == id ? documents.Keys.FirstOrDefault() : state.ActiveDocumentId,
                SessionRevision = Next(state.SessionRevision),
                InteractionRevision = Next(state.InteractionRevision) };
            return new(true);
        }
    }

    internal PasteMutationResult ActivateDocument(string id)
    {
        lock (gate)
        {
            if (id == null || !state.Documents.ContainsKey(id)) return new(false, "unknown-document");
            state = state with { ActiveDocumentId = id, SessionRevision = Next(state.SessionRevision),
                InteractionRevision = Next(state.InteractionRevision) };
            return new(true);
        }
    }

    internal void NavigatePage()
    {
        lock (gate) state = state with { PageRevision = Next(state.PageRevision),
            SessionRevision = Next(state.SessionRevision), InteractionRevision = Next(state.InteractionRevision) };
    }

    // Future adapter must call for selection, mode, focus, IME and editor replacement changes.
    internal void InvalidateInteraction()
    {
        lock (gate) state = state with { InteractionRevision = Next(state.InteractionRevision) };
    }

    internal PasteMutationResult ChangePath(string id, string? pathIdentity)
    {
        lock (gate)
        {
            if (id == null || !state.Documents.TryGetValue(id, out var document)) return new(false, "unknown-document");
            var error = PathError(pathIdentity);
            if (error != null) return new(false, error);
            Publish(document with { PathIdentity = pathIdentity, PathRevision = Next(document.PathRevision) }, false);
            return new(true);
        }
    }

    internal PasteMutationResult MarkSaved(string id)
    {
        lock (gate)
        {
            if (id == null || !state.Documents.TryGetValue(id, out var document)) return new(false, "unknown-document");
            Publish(document with { SavedText = document.Text, ForceDirty = false }, false);
            return new(true);
        }
    }

    // Represents versioned change/flush, including a host-authorized inactive-tab update.
    // An accepted identical string still advances revisions, so older messages cannot replay.
    internal PasteMutationResult ApplyChange(PasteVersion expected, string text)
    {
        lock (gate)
        {
            var error = VersionError(expected, false);
            if (error != null) return new(false, error);
            error = TextError(text, MaxDocumentBytes, "document-budget", out int bytes);
            if (error != null) return new(false, error);
            error = BudgetError(expected.DocumentId, bytes);
            if (error != null) return new(false, error);
            var document = state.Documents[expected.DocumentId];
            Publish(document with { Text = text, Utf8Bytes = bytes, ContentRevision = Next(document.ContentRevision),
                RecoveryRevision = Next(document.RecoveryRevision) }, true);
            return new(true);
        }
    }

    internal PasteTransactionReply Prepare(PasteVersion expected, PasteCandidate candidate)
    {
        lock (gate)
        {
            long now = Now();
            Sweep(now);
            var error = VersionError(expected, true);
            if (error != null) return new(PasteTransactionState.Rejected, Error: error);
            error = CandidateError(candidate, out var size);
            if (error != null) return new(PasteTransactionState.Rejected, Error: error);
            error = BudgetError(expected.DocumentId, size.Markdown);
            if (error != null) return new(PasteTransactionState.Rejected, Error: error);
            if (tickets.Values.Count(x => x.Candidate != null) >= MaxPreparedTickets ||
                size.Payload > MaxPreparedPayloadBytes - retainedPayloadBytes)
                return new(PasteTransactionState.Rejected, Error: "ticket-capacity");
            long sequence = checked(ticketSequence + 1);
            string token = "paste-" + storeId + "-" + sequence.ToString("x16");
            string candidateId = Fingerprint(candidate, size);
            var reply = new PasteTransactionReply(PasteTransactionState.Prepared, token, candidateId);
            var ticket = new Ticket { Version = expected, Token = token, CandidateId = candidateId,
                Candidate = candidate, MarkdownBytes = size.Markdown, PayloadBytes = size.Payload,
                CreatedAt = now, Sequence = sequence, Reply = reply };
            tickets.Add(token, ticket);
            ticketSequence = sequence;
            retainedPayloadBytes += size.Payload;
            return reply;
        }
    }

    // Only a ticket and its bound fingerprint are accepted. There is no replacement-text argument.
    // All validation, candidate consumption, receipt creation and publication share the same lock.
    internal PasteTransactionReply Commit(string token, string candidateId)
    {
        lock (gate)
        {
            long now = Now();
            Sweep(now);
            if (!TryTicket(token, out var ticket)) return Unknown();
            if (!string.Equals(ticket.CandidateId, candidateId, StringComparison.Ordinal))
            {
                if (ticket.Candidate != null)
                    return Finish(ticket, new(PasteTransactionState.Rejected, token, ticket.CandidateId,
                        "candidate-mismatch"), now);
                return new(PasteTransactionState.Rejected, token, ticket.CandidateId, "candidate-mismatch");
            }
            if (ticket.Candidate == null) return ticket.Reply;
            var candidate = ticket.Candidate;
            // The retained candidate and its validated byte count cannot change. Recheck
            // the actual host budget/version, not immutable text already validated at prepare.
            var error = VersionError(ticket.Version, true) ?? BudgetError(ticket.Version.DocumentId, ticket.MarkdownBytes);
            if (error != null)
                return Finish(ticket, new(PasteTransactionState.Rejected, token, ticket.CandidateId, error), now);

            var document = state.Documents[ticket.Version.DocumentId];
            var updated = document with { Text = candidate.Markdown, Utf8Bytes = ticket.MarkdownBytes,
                ContentRevision = Next(document.ContentRevision), RecoveryRevision = Next(document.RecoveryRevision),
                PasteApplications = Next(document.PasteApplications) };
            var documents = CopyDocuments();
            documents[document.Id] = updated;
            var next = state with { Documents = Freeze(documents), SessionRevision = Next(state.SessionRevision),
                Utf8Bytes = state.Utf8Bytes - document.Utf8Bytes + updated.Utf8Bytes,
                RecoveryRevision = Next(state.RecoveryRevision), PasteApplications = Next(state.PasteApplications) };
            var receipt = new PasteCommitReceipt(document.Id, document.Generation, updated.ContentRevision,
                next.SessionRevision, next.RecoveryRevision, next.PasteApplications, ticket.CandidateId);
            var reply = new PasteTransactionReply(PasteTransactionState.Committed, token, ticket.CandidateId,
                Receipt: receipt);
            // No callbacks, I/O or DOM work after the state is constructed. This is an in-memory
            // linearization point, not a cross-process/durable atomic-commit guarantee.
            state = next;
            return Finish(ticket, reply, now);
        }
    }

    internal PasteTransactionReply Cancel(string token)
    {
        lock (gate)
        {
            long now = Now();
            Sweep(now);
            if (!TryTicket(token, out var ticket)) return Unknown();
            return ticket.Candidate == null ? ticket.Reply : Finish(ticket,
                new(PasteTransactionState.Cancelled, token, ticket.CandidateId), now);
        }
    }

    internal PasteTransactionReply Status(string token)
    {
        lock (gate)
        {
            long now = Now();
            Sweep(now);
            if (!TryTicket(token, out var ticket)) return Unknown();
            if (ticket.Candidate != null && VersionError(ticket.Version, true) is string error)
                return Finish(ticket, new(PasteTransactionState.Rejected, token, ticket.CandidateId, error), now);
            return ticket.Reply;
        }
    }

    internal PasteRetention Retention
    {
        get { lock (gate) { Sweep(Now()); int prepared = tickets.Values.Count(x => x.Candidate != null);
            return new(prepared, tickets.Count - prepared, retainedPayloadBytes); } }
    }

    void Publish(PasteDocument document, bool recovery)
    {
        var documents = CopyDocuments();
        documents[document.Id] = document;
        state = state with { Documents = Freeze(documents), SessionRevision = Next(state.SessionRevision),
            Utf8Bytes = state.Utf8Bytes - state.Documents[document.Id].Utf8Bytes + document.Utf8Bytes,
            RecoveryRevision = recovery ? Next(state.RecoveryRevision) : state.RecoveryRevision };
    }

    PasteVersion Version(PasteDocument document) => new(storeId, state.PageRevision, document.Id,
        document.Generation, document.PathRevision, document.ContentRevision,
        state.SessionRevision, state.InteractionRevision);

    string? VersionError(PasteVersion? expected, bool requireActive)
    {
        if (expected == null || !string.Equals(expected.StoreId, storeId, StringComparison.Ordinal)) return "stale-store";
        if (expected.DocumentId == null || !state.Documents.TryGetValue(expected.DocumentId, out var document)) return "stale-document";
        if (expected != Version(document)) return "stale-version";
        if (requireActive && state.ActiveDocumentId != expected.DocumentId) return "inactive-document";
        return null;
    }

    string? BudgetError(string? replaceId, int replacementBytes)
    {
        budgetChecks = Next(budgetChecks);
        // Every accepted text enters through strict validation. These exact counts and the
        // aggregate are host-owned, immutable and updated under gate, never caller estimates.
        long oldBytes = replaceId == null ? 0 : state.Documents[replaceId].Utf8Bytes;
        return state.Utf8Bytes - oldBytes + replacementBytes > MaxSessionBytes ? "session-budget" : null;
    }

    string? CandidateError(PasteCandidate? candidate, out CandidateSize size)
    {
        size = default;
        if (candidate == null) return "invalid-candidate";
        var error = TextError(candidate.Markdown, MaxDocumentBytes, "document-budget", out int markdown);
        if (error != null) return error;
        error = TextError(candidate.Ir, MaxIrBytes, "ir-budget", out int ir);
        if (error != null) return error;
        error = TextError(candidate.Selection, MaxSelectionBytes, "selection-budget", out int selection);
        if (error != null) return error;
        size = new(markdown, ir, selection);
        return null;
    }

    string? TextError(string? text, int limit, string limitError, out int bytes)
    {
        bytes = 0;
        if (text == null) return "invalid-string";
        if (text.Length > limit) return limitError;
        if (text.Contains('\0')) return "nul-character";
        validationPasses = Next(validationPasses);
        validatedCodeUnits = checked(validatedCodeUnits + text.Length);
        try { bytes = StrictUtf8.GetByteCount(text); }
        catch (EncoderFallbackException) { return "invalid-unicode"; }
        return bytes > limit ? limitError : null;
    }

    string? IdentityError(string? value, int limit) =>
        string.IsNullOrEmpty(value) ? "invalid-identity" : TextError(value, limit, "identity-budget", out _);
    string? PathError(string? path) => path == null ? null : IdentityError(path, 4096);
    static IReadOnlyDictionary<string, PasteDocument> Freeze(Dictionary<string, PasteDocument> documents) =>
        new ReadOnlyDictionary<string, PasteDocument>(documents);
    Dictionary<string, PasteDocument> CopyDocuments() => new(state.Documents, StringComparer.Ordinal);
    static long Next(long revision) => checked(revision + 1);
    static PasteTransactionReply Unknown() => new(PasteTransactionState.Unknown, Error: "unknown-ticket");
    bool TryTicket(string? token, out Ticket ticket)
    {
        ticket = null!;
        return token != null && token.Length <= 80 && tickets.TryGetValue(token, out ticket!);
    }
    long Now()
    {
        // Clamp a faulty/backwards clock; it can never resurrect an expired transaction.
        lastTime = Math.Max(lastTime, milliseconds());
        return lastTime;
    }

    PasteTransactionReply Finish(Ticket ticket, PasteTransactionReply reply, long now)
    {
        retainedPayloadBytes -= ticket.PayloadBytes;
        ticket.PayloadBytes = 0;
        ticket.Candidate = null;
        ticket.Reply = reply;
        ticket.TerminalAt = now;
        TrimTerminals();
        return reply;
    }

    void Sweep(long now)
    {
        // All retained payload and terminal counts are bounded even when no further calls arrive.
        // Expiry/retention removal is lazy; no timers or background work are created.
        foreach (var ticket in tickets.Values.ToArray())
        {
            if (ticket.Candidate != null && now - ticket.CreatedAt >= PreparedLifetimeMs)
                Finish(ticket, new(PasteTransactionState.Expired, ticket.Token, ticket.CandidateId, "expired-ticket"),
                    ticket.CreatedAt + PreparedLifetimeMs);
            else if (ticket.Candidate != null && VersionError(ticket.Version, true) is string error)
                Finish(ticket, new(PasteTransactionState.Rejected, ticket.Token, ticket.CandidateId, error), now);
            if (ticket.Candidate == null && now - ticket.TerminalAt >= TerminalLifetimeMs)
                tickets.Remove(ticket.Token);
        }
    }

    void TrimTerminals()
    {
        while (tickets.Values.Count(x => x.Candidate == null) > MaxTerminalTickets)
        {
            var oldest = tickets.Values.Where(x => x.Candidate == null)
                .OrderBy(x => x.TerminalAt).ThenBy(x => x.Sequence).First();
            tickets.Remove(oldest.Token);
        }
    }

    static string Fingerprint(PasteCandidate candidate, CandidateSize size)
    {
        // Length-delimited strict UTF-8 fields, bounded scratch buffer, no normalization.
        // Fingerprint is an integrity label, not an authorization secret or user-gesture proof.
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        Span<byte> prefix = stackalloc byte[4];
        Span<byte> buffer = stackalloc byte[4096];
        foreach (var (text, bytes) in new[] { (candidate.Markdown, size.Markdown),
            (candidate.Ir, size.Ir), (candidate.Selection, size.Selection) })
        {
            BinaryPrimitives.WriteInt32LittleEndian(prefix, bytes);
            hash.AppendData(prefix);
            var encoder = StrictUtf8.GetEncoder();
            int offset = 0;
            while (offset < text.Length)
            {
                encoder.Convert(text.AsSpan(offset), buffer, true, out int charsUsed, out int bytesUsed, out _);
                hash.AppendData(buffer[..bytesUsed]);
                offset += charsUsed;
            }
        }
        return "sha256:" + Convert.ToHexString(hash.GetHashAndReset());
    }
}
