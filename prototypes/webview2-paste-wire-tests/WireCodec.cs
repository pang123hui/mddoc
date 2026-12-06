using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using MdDocPrototype.ExperimentalPaste;

internal sealed class WireException(string code) : Exception(code);
internal sealed record WireEnvelope(long? RequestId, string? Kind, object? Reply, string? ProtocolError);

// A bounded, deliberately narrow TEST protocol, not a production IPC adapter.
internal static class WireCodec
{
    internal const long MaxSafe = 9_007_199_254_740_991;
    internal const int MaxLineBytes = 65_536;
    internal static readonly UTF8Encoding Utf8 = new(false, true);
    internal static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = null,
        PropertyNameCaseInsensitive = false,
        NumberHandling = JsonNumberHandling.Strict,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        MaxDepth = 16,
        Converters = { new SafeLongConverter(), new StateConverter() }
    };

    internal static void Shape(JsonElement value, params string[] keys)
    {
        if (value.ValueKind != JsonValueKind.Object) throw new WireException("object-required");
        var found = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in value.EnumerateObject())
            if (!found.Add(property.Name) || !keys.Contains(property.Name, StringComparer.Ordinal))
                throw new WireException("unsupported-fields");
        if (found.Count != keys.Length) throw new WireException("missing-fields");
    }

    internal static void Unique(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Object)
        {
            var found = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in value.EnumerateObject())
            {
                if (!found.Add(property.Name)) throw new WireException("duplicate-fields");
                Unique(property.Value);
            }
        }
        else if (value.ValueKind == JsonValueKind.Array)
            foreach (var item in value.EnumerateArray()) Unique(item);
    }

    internal static string String(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.String) throw new WireException("string-required");
        var text = value.GetString() ?? throw new WireException("string-required");
        try { Utf8.GetByteCount(text); }
        catch (EncoderFallbackException) { throw new WireException("invalid-unicode"); }
        return text;
    }

    internal static long Counter(JsonElement value, bool successor = false)
    {
        if (value.ValueKind != JsonValueKind.Number) throw new WireException("integer-required");
        // Reject exponent, decimal, string, negative and rounded representations.
        var raw = value.GetRawText();
        if (!long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out long result) ||
            result < 0 || result > MaxSafe || (successor && result == MaxSafe))
            throw new WireException("unsafe-counter");
        return result;
    }

    internal static PasteVersion Version(JsonElement value)
    {
        Shape(value, "StoreId", "PageRevision", "DocumentId", "DocumentGeneration",
            "PathRevision", "ContentRevision", "SessionRevision", "InteractionRevision");
        string store = String(value.GetProperty("StoreId")), document = String(value.GetProperty("DocumentId"));
        if (store.Length == 0 || document.Length == 0) throw new WireException("empty-identity");
        return new(store, Counter(value.GetProperty("PageRevision")), document,
            Counter(value.GetProperty("DocumentGeneration")), Counter(value.GetProperty("PathRevision")),
            Counter(value.GetProperty("ContentRevision"), true), Counter(value.GetProperty("SessionRevision"), true),
            Counter(value.GetProperty("InteractionRevision")));
    }

    internal static PasteCandidate Candidate(JsonElement value)
    {
        Shape(value, "Markdown", "Ir", "Selection");
        return new(String(value.GetProperty("Markdown")), String(value.GetProperty("Ir")), String(value.GetProperty("Selection")));
    }

    internal static string Serialize(object value)
    {
        var json = JsonSerializer.Serialize(value, Options);
        if (Utf8.GetByteCount(json) > MaxLineBytes) throw new WireException("response-too-large");
        return json;
    }

    // Bounded bytes before JSON parsing. Oversized lines are drained, not accumulated.
    internal static (string? Text, string? Error) ReadLine(Stream input)
    {
        using var bytes = new MemoryStream();
        bool over = false, any = false;
        while (true)
        {
            int next = input.ReadByte();
            if (next == -1 || next == 10)
            {
                if (!any && next == -1) return (null, null);
                if (over) return ("", "line-too-large");
                try { return (Utf8.GetString(bytes.GetBuffer(), 0, (int)bytes.Length), null); }
                catch (DecoderFallbackException) { return ("", "invalid-utf8"); }
            }
            any = true;
            if (bytes.Length >= MaxLineBytes) over = true;
            else bytes.WriteByte((byte)next);
        }
    }

    internal static string[] SelfTest()
    {
        var passed = new List<string>();
        void Reject(string name, Action action)
        {
            try { action(); }
            catch (Exception e) when (e is JsonException or WireException) { passed.Add(name); return; }
            throw new InvalidOperationException("codec-self-test-failed:" + name);
        }
        if (Serialize(MaxSafe) != MaxSafe.ToString(CultureInfo.InvariantCulture)) throw new InvalidOperationException("safe-limit");
        passed.Add("serialize-exact-max-safe-integer");
        Reject("reject-outbound-unsafe-long", () => Serialize(MaxSafe + 1));
        Reject("reject-outbound-negative-long", () => Serialize(-1L));
        foreach (string invalid in new[] { "0", "\"0\"", "\"prepared\"", "\"Other\"", "null" })
            Reject("reject-enum:" + invalid, () => JsonSerializer.Deserialize<PasteTransactionState>(invalid, Options));
        foreach (var state in Enum.GetValues<PasteTransactionState>())
        {
            string encoded = JsonSerializer.Serialize(state, Options);
            if (encoded != "\"" + state + "\"" || JsonSerializer.Deserialize<PasteTransactionState>(encoded, Options) != state)
                throw new InvalidOperationException("enum-roundtrip");
            passed.Add("enum-roundtrip:" + state);
        }
        Reject("reject-undefined-enum", () => Serialize((PasteTransactionState)99));
        return passed.ToArray();
    }

    sealed class SafeLongConverter : JsonConverter<long>
    {
        public override long Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
        {
            using var value = JsonDocument.ParseValue(ref reader);
            return Counter(value.RootElement);
        }
        public override void Write(Utf8JsonWriter writer, long value, JsonSerializerOptions options)
        {
            if (value < 0 || value > MaxSafe) throw new WireException("unsafe-outbound-counter");
            writer.WriteNumberValue(value);
        }
    }

    sealed class StateConverter : JsonConverter<PasteTransactionState>
    {
        public override PasteTransactionState Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
        {
            if (reader.TokenType != JsonTokenType.String ||
                !Enum.TryParse<PasteTransactionState>(reader.GetString(), false, out var state) ||
                !Enum.IsDefined(state) || reader.GetString() != state.ToString()) throw new JsonException("enum-name-required");
            return state;
        }
        public override void Write(Utf8JsonWriter writer, PasteTransactionState value, JsonSerializerOptions options)
        {
            if (!Enum.IsDefined(value)) throw new WireException("undefined-enum");
            writer.WriteStringValue(value.ToString());
        }
    }
}