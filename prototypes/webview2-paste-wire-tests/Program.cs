using System.Text.Json;
using MdDocPrototype.ExperimentalPaste;

// Synthetic in-memory host only. stdin/stdout are its only data sources/sinks.
// reset/change/advance/invalidate/probes are trusted test controls, never product IPC.
internal static class Program
{
    static long now;
    static PasteTransactionCore core = new(() => now);
    static string documentId = "doc";

    static int Main()
    {
        using var input = Console.OpenStandardInput();
        using var output = new StreamWriter(Console.OpenStandardOutput(), WireCodec.Utf8) { AutoFlush = true, NewLine = "\n" };
        while (true)
        {
            var line = WireCodec.ReadLine(input);
            if (line.Text == null) return 0;
            long? requestId = null;
            string? kind = null;
            object? reply = null;
            string? error = line.Error;
            try
            {
                if (error != null) throw new WireException(error);
                using var json = JsonDocument.Parse(line.Text, new JsonDocumentOptions { MaxDepth = 16 });
                var root = json.RootElement;
                WireCodec.Unique(root);
                WireCodec.Shape(root, "RequestId", "Kind", "Payload");
                long requestedId = WireCodec.Counter(root.GetProperty("RequestId"));
                if (requestedId == 0) throw new WireException("request-id-required");
                requestId = requestedId;
                string requestedKind = WireCodec.String(root.GetProperty("Kind"));
                if (!new[] { "reset", "snapshot", "prepare", "commit", "status", "cancel", "change",
                    "invalidate", "advance", "probeVersion", "codecSelfTest" }.Contains(requestedKind, StringComparer.Ordinal))
                    throw new WireException("unsupported-kind");
                kind = requestedKind;
                reply = Dispatch(kind, root.GetProperty("Payload"));
            }
            catch (WireException e) { error = e.Message; }
            catch (JsonException) { error = "invalid-json"; }
            catch (InvalidOperationException) { error = "invalid-json-value"; }
            catch (ArgumentException) { error = "invalid-value"; }
            catch (OverflowException) { error = "counter-overflow"; }
            string serialized;
            try { serialized = WireCodec.Serialize(new WireEnvelope(requestId, kind, reply, error)); }
            catch (WireException e) { serialized = WireCodec.Serialize(new WireEnvelope(requestId, null, null, e.Message)); }
            output.WriteLine(serialized);
        }
    }

    static object Dispatch(string kind, JsonElement payload)
    {
        switch (kind)
        {
            case "reset":
                WireCodec.Shape(payload, "DocumentId", "Text");
                string id = WireCodec.String(payload.GetProperty("DocumentId"));
                string text = WireCodec.String(payload.GetProperty("Text"));
                var replacement = new PasteTransactionCore(() => now);
                var opened = replacement.OpenDocument(id, text);
                if (!opened.Applied) throw new WireException(opened.Error ?? "open-failed");
                now = 0;
                core = replacement;
                documentId = id;
                return Snapshot();
            case "snapshot":
                WireCodec.Shape(payload);
                return Snapshot();
            case "prepare":
                WireCodec.Shape(payload, "Version", "Candidate");
                return core.Prepare(WireCodec.Version(payload.GetProperty("Version")), WireCodec.Candidate(payload.GetProperty("Candidate")));
            case "commit":
                WireCodec.Shape(payload, "Token", "CandidateId");
                return core.Commit(WireCodec.String(payload.GetProperty("Token")), WireCodec.String(payload.GetProperty("CandidateId")));
            case "status":
                WireCodec.Shape(payload, "Token");
                return core.Status(WireCodec.String(payload.GetProperty("Token")));
            case "cancel":
                WireCodec.Shape(payload, "Token");
                return core.Cancel(WireCodec.String(payload.GetProperty("Token")));
            case "change":
                WireCodec.Shape(payload, "Version", "Text");
                return core.ApplyChange(WireCodec.Version(payload.GetProperty("Version")), WireCodec.String(payload.GetProperty("Text")));
            case "invalidate":
                WireCodec.Shape(payload);
                core.InvalidateInteraction();
                return Snapshot();
            case "advance":
                WireCodec.Shape(payload, "Milliseconds");
                long step = WireCodec.Counter(payload.GetProperty("Milliseconds"));
                if (step > WireCodec.MaxSafe - now) throw new WireException("unsafe-clock");
                now += step;
                return new { Now = now };
            case "probeVersion":
                WireCodec.Shape(payload, "Version");
                return WireCodec.Version(payload.GetProperty("Version"));
            case "codecSelfTest":
                WireCodec.Shape(payload);
                return new { Checks = WireCodec.SelfTest() };
            default: throw new WireException("unsupported-kind");
        }
    }

    static object Snapshot()
    {
        var state = core.Snapshot;
        if (!state.Documents.TryGetValue(documentId, out var document)) throw new WireException("no-document");
        return new
        {
            Version = core.CaptureVersion(documentId), document.Text, document.SavedText, document.Dirty,
            document.Utf8Bytes, document.ContentRevision, document.RecoveryRevision, document.PasteApplications,
            state.SessionRevision, HostRecoveryRevision = state.RecoveryRevision,
            HostPasteApplications = state.PasteApplications, Retention = core.Retention
        };
    }
}