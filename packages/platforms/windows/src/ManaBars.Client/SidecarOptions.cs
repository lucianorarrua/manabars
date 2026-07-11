using System.Globalization;

namespace ManaBars.Client;

/// <summary>
/// The configuration the UI wants a snapshot for. <see cref="SidecarArgumentBuilder"/>
/// turns it into the sidecar's CLI-flags-plus-env invocation contract (ADR 0004).
/// API keys are the one setting passed via environment, never a flag, so they
/// don't land in the process table.
/// </summary>
public sealed record SidecarOptions
{
    public IReadOnlyList<string> Providers { get; init; } = [];

    /// <summary>Providers to force-fresh this run (bypasses the cache interval).</summary>
    public IReadOnlyList<string> Refresh { get; init; } = [];

    public string? PrincipalProvider { get; init; }

    /// <summary>Window the orb tracks: <c>session</c> or <c>weekly</c>.</summary>
    public string? OrbWindow { get; init; }

    /// <summary><c>icon-percent</c> / <c>icon-only</c> / <c>compact</c>.</summary>
    public string? PanelMode { get; init; }

    /// <summary>Cache reuse interval; the sidecar floors nothing, the UI heartbeat does.</summary>
    public int? MinIntervalSeconds { get; init; }

    public double? WarnPct { get; init; }
    public double? ExhaustedPct { get; init; }
    public double? PaceTolerancePct { get; init; }

    /// <summary>Per-provider credential-file path overrides.</summary>
    public IReadOnlyDictionary<string, string> CredentialPaths { get; init; } =
        new Dictionary<string, string>();

    /// <summary>Per-provider API keys for key-based providers (env-only).</summary>
    public IReadOnlyDictionary<string, string> ApiKeys { get; init; } =
        new Dictionary<string, string>();

    public string? CacheDir { get; init; }

    /// <summary>IANA zone the presenter uses for absolute reset times.</summary>
    public string? TimeZone { get; init; }

    /// <summary>BCP-47 locale for weekday names.</summary>
    public string? Locale { get; init; }
}

/// <summary>Builds the sidecar's argv + environment from <see cref="SidecarOptions"/>.</summary>
public static class SidecarArgumentBuilder
{
    public static SidecarInvocation Build(SidecarOptions options)
    {
        var args = new List<string>();

        void ListFlag(string name, IReadOnlyList<string> values)
        {
            if (values.Count > 0)
            {
                args.Add($"--{name}");
                args.Add(string.Join(",", values));
            }
        }

        void ValueFlag(string name, string? value)
        {
            if (!string.IsNullOrEmpty(value))
            {
                args.Add($"--{name}");
                args.Add(value);
            }
        }

        void NumberFlag(string name, double? value)
        {
            if (value is { } v)
            {
                args.Add($"--{name}");
                args.Add(v.ToString(CultureInfo.InvariantCulture));
            }
        }

        ListFlag("providers", options.Providers);
        ListFlag("refresh", options.Refresh);
        ValueFlag("principal-provider", options.PrincipalProvider);
        ValueFlag("orb-window", options.OrbWindow);
        ValueFlag("panel-mode", options.PanelMode);
        if (options.MinIntervalSeconds is { } interval)
        {
            args.Add("--min-interval-sec");
            args.Add(interval.ToString(CultureInfo.InvariantCulture));
        }

        NumberFlag("warn-pct", options.WarnPct);
        NumberFlag("exhausted-pct", options.ExhaustedPct);
        NumberFlag("pace-tolerance-pct", options.PaceTolerancePct);

        foreach (var (provider, path) in options.CredentialPaths)
        {
            args.Add("--credential-path");
            args.Add($"{provider}={path}");
        }

        ValueFlag("cache-dir", options.CacheDir);
        ValueFlag("time-zone", options.TimeZone);
        ValueFlag("locale", options.Locale);

        var env = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (provider, key) in options.ApiKeys)
        {
            env[$"MANABARS_API_KEY_{provider.ToUpperInvariant()}"] = key;
        }

        return new SidecarInvocation(args, env);
    }
}
