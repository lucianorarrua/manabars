using ManaBars.Client;

namespace ManaBars.App.Services;

/// <summary>
/// The app's runtime configuration — what to ask the sidecar for and how to render
/// it. #28 uses the fixed defaults below; #29 makes it persisted and user-editable
/// (settings window) and applies changes live. Kept as an immutable record so a
/// changed config is a fresh value the services swap in.
/// </summary>
public sealed record AppConfig
{
    public IReadOnlyList<string> Providers { get; init; } = new[] { "anthropic", "openai" };

    public string PrincipalProvider { get; init; } = "anthropic";

    /// <summary>Window the tray orb tracks: <c>session</c> or <c>weekly</c>.</summary>
    public string OrbWindow { get; init; } = "session";

    /// <summary><c>icon-percent</c> / <c>icon-only</c> / <c>compact</c>.</summary>
    public string PanelMode { get; init; } = "icon-percent";

    /// <summary>Heartbeat / cache interval in seconds. Floored at 300 (spec).</summary>
    public int PollIntervalSeconds { get; init; } = 300;

    /// <summary>Per-provider credential-file overrides; empty = the sidecar's defaults.</summary>
    public IReadOnlyDictionary<string, string> CredentialPaths { get; init; } =
        new Dictionary<string, string>();

    /// <summary>
    /// BCP-47 locale for the whole UI (baked envelope + live-tick strings). Passed
    /// to the sidecar as <c>--locale</c> and mirrored by the live-tick catalog.
    /// English by default, matching the presenter (#46/#48).
    /// </summary>
    public string Locale { get; init; } = "en";

    /// <summary>UI theme: <c>auto</c> (follow Windows) / <c>light</c> / <c>dark</c>.</summary>
    public string Theme { get; init; } = "auto";

    public const int MinPollIntervalSeconds = 300;

    /// <summary>
    /// Providers the app knows how to show, with their display name and the friendly
    /// default credential path. The settings window renders a toggle per entry, and
    /// the orb/flyout only ever surface these. Order is display order.
    /// </summary>
    public static readonly IReadOnlyList<KnownProvider> KnownProviders = new[]
    {
        new KnownProvider("anthropic", "Claude", @"%USERPROFILE%\.claude\.credentials.json"),
        new KnownProvider("openai", "Codex", @"%USERPROFILE%\.codex\auth.json"),
    };

    /// <summary>Is this provider currently enabled (polled + shown)?</summary>
    public bool IsProviderEnabled(string id) => Providers.Contains(id);

    /// <summary>The floored heartbeat interval actually used to schedule polls.</summary>
    public int EffectivePollIntervalSeconds => Math.Max(MinPollIntervalSeconds, PollIntervalSeconds);

    /// <summary>
    /// Build the sidecar invocation options. <paramref name="refresh"/> lists the
    /// providers to force-fresh this run (bypassing the cache interval) — used by
    /// "Actualizar todo" and the refresh-on-open.
    /// </summary>
    public SidecarOptions ToSidecarOptions(IReadOnlyList<string>? refresh = null) => new()
    {
        Providers = Providers,
        Refresh = refresh ?? Array.Empty<string>(),
        PrincipalProvider = PrincipalProvider,
        OrbWindow = OrbWindow,
        PanelMode = PanelMode,
        MinIntervalSeconds = EffectivePollIntervalSeconds,
        CredentialPaths = ExpandedCredentialPaths(),
        TimeZone = LocalIanaTimeZone(),
        Locale = Locale,
    };

    /// <summary>
    /// Credential overrides with Windows environment variables expanded — the
    /// sidecar (Node/Bun) reads the path literally and won't expand
    /// <c>%USERPROFILE%</c> itself.
    /// </summary>
    private IReadOnlyDictionary<string, string> ExpandedCredentialPaths()
    {
        if (CredentialPaths.Count == 0)
        {
            return CredentialPaths;
        }

        var expanded = new Dictionary<string, string>(CredentialPaths.Count, StringComparer.Ordinal);
        foreach (var (provider, path) in CredentialPaths)
        {
            expanded[provider] = Environment.ExpandEnvironmentVariables(path);
        }

        return expanded;
    }

    /// <summary>
    /// The local zone as an IANA id (the sidecar's presenter expects IANA, but the
    /// Windows <see cref="TimeZoneInfo.Local"/> id is a Windows id). Only affects the
    /// sidecar's throwaway snapshot-time text — the resident UI re-derives reset
    /// text live in C# (ADR 0007) — so an unmappable zone safely falls back to null.
    /// </summary>
    private static string? LocalIanaTimeZone() =>
        TimeZoneInfo.TryConvertWindowsIdToIanaId(TimeZoneInfo.Local.Id, out var iana) ? iana : null;
}

/// <summary>A provider the app can show: id, display name, default credential path.</summary>
public sealed record KnownProvider(string Id, string Name, string DefaultCredentialPath);
