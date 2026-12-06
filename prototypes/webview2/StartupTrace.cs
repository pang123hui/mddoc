using System.Diagnostics;
using System.Text.Json;

namespace MdDocPrototype;

// Test-only bounded instrumentation. Release builds contain only no-op entry points.
internal static class StartupTrace
{
#if DEBUG || MDDOC_PROFILE
    private static readonly bool enabled = Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST") == "1" && Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_STARTUP_TRACE") == "1";
    private static readonly Stopwatch clock = Stopwatch.StartNew();
    private static readonly object sync = new();
    private static readonly List<object> events = new();
    private static readonly HashSet<string> emitted = new(StringComparer.Ordinal);
    private static readonly HashSet<string> allowed = new("main.enter app.configured runtime.available host.constructed host.shown manifest.ready environment.begin environment.end ensure.begin ensure.end bridge.ready navigate navigation.completed frontend.domcontentloaded frontend.ready".Split(' '), StringComparer.Ordinal);
    private static string? target;
    private static double writeMs;
    private static int writes;
    internal static bool Enabled => enabled;
    internal static void Configure(string dataDir)
    {
        if (!enabled) return;
        try
        {
            var supplied = Environment.GetEnvironmentVariable("MDDOC_TEST_DATA");
            if (string.IsNullOrEmpty(supplied) || !Path.IsPathFullyQualified(supplied) || !Path.IsPathFullyQualified(dataDir)) return;
            var full = Path.GetFullPath(dataDir);
            if (!string.Equals(full.TrimEnd(Path.DirectorySeparatorChar), Path.GetFullPath(supplied).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase)) return;
            if (full.StartsWith(@"\\") || new DriveInfo(Path.GetPathRoot(full)!).DriveType != DriveType.Fixed) return;
            NoLinks(full);
            Directory.CreateDirectory(full);
            lock (sync) { target = Path.Combine(full, "startup-timing.json"); Flush(); }
        }
        catch { /* Optional diagnostics must not change startup success/failure. */ }
    }
    internal static void Mark(string label) => Add(label, null);
    internal static void RecordFrontend(double timeOrigin, double now)
    {
        if (!enabled || !double.IsFinite(timeOrigin) || !double.IsFinite(now) || timeOrigin <= 0 || now < 0 || now > 180000) return;
        Add("frontend.ready", new { timeOrigin, now });
    }
    internal static void RecordDomContentLoaded(double timeOrigin, double now)
    {
        if (!enabled || !double.IsFinite(timeOrigin) || !double.IsFinite(now) || timeOrigin <= 0 || now < 0 || now > 180000) return;
        Add("frontend.domcontentloaded", new { timeOrigin, now });
    }
    private static void Add(string name, object? details)
    {
        if (!enabled || !allowed.Contains(name)) return;
        lock (sync)
        {
            if (events.Count >= 32 || !emitted.Add(name)) return;
            events.Add(new { name, elapsedMs = clock.Elapsed.TotalMilliseconds, utc = DateTimeOffset.UtcNow.ToString("O"), details });
            Flush();
        }
    }
    private static void NoLinks(string p)
    {
        for (string? current = Path.GetFullPath(p); !string.IsNullOrEmpty(current); current = Path.GetDirectoryName(current))
            if ((Directory.Exists(current) || File.Exists(current)) && (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) throw new IOException("Diagnostic path cannot use reparse points.");
    }
    private static void Flush()
    {
        if (target == null) return;
        var start = clock.Elapsed.TotalMilliseconds;
        try
        {
            NoLinks(target); NoLinks(target + ".tmp");
            var json = JsonSerializer.Serialize(new { schemaVersion = 1, clock = "Stopwatch milliseconds from first StartupTrace access; managed pre-Main time excluded", pid = Environment.ProcessId, events, instrumentation = new { completedWrites = writes, completedWriteMs = writeMs, note = "Synchronous diagnostic write overhead is included in phase durations; totals exclude this final write." } });
            File.WriteAllText(target + ".tmp", json);
            File.Move(target + ".tmp", target, true);
            writes++;
        }
        catch { /* Missing trace remains a visible test failure, not an application failure. */ }
        finally { writeMs += clock.Elapsed.TotalMilliseconds - start; }
    }
#else
    internal static bool Enabled => false;
    internal static void Configure(string dataDir) { }
    internal static void Mark(string label) { }
    internal static void RecordFrontend(double timeOrigin, double now) { }
    internal static void RecordDomContentLoaded(double timeOrigin, double now) { }
#endif
}
