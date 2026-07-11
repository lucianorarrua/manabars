namespace ManaBars.Client;

/// <summary>
/// The <c>UsageSnapshot</c> contract as C# records — the raw normalized data the
/// core produces (see <c>CONTEXT.md</c> and ADR 0001). Mirrors the TypeScript
/// contract field-for-field; JSON keys are camelCase and matched
/// case-insensitively (see <see cref="SidecarJson"/>).
///
/// The small closed vocabularies (<c>status</c>, <c>display</c>) are kept as
/// plain strings rather than enums so an unrecognized value from a newer core
/// never throws at the boundary — the version check (<see cref="EnvelopeParser"/>)
/// is what guards contract drift.
/// </summary>
public sealed record UsageSnapshot
{
    public int Version { get; init; }

    /// <summary>ISO 8601 instant the snapshot was generated.</summary>
    public string GeneratedAt { get; init; } = "";

    public IReadOnlyList<ProviderUsage> Providers { get; init; } = [];
}

/// <summary>One provider's normalized state.</summary>
public sealed record ProviderUsage
{
    public string Provider { get; init; } = "";
    public string Label { get; init; } = "";
    public string? Plan { get; init; }
    public IReadOnlyList<UsageItem> Items { get; init; } = [];

    /// <summary>Roll-up health: <c>ok</c> / <c>warn</c> / <c>exhausted</c> / <c>error</c>.</summary>
    public string Status { get; init; } = "";

    /// <summary>Are the items cached fallback (the latest fetch failed)?</summary>
    public bool Stale { get; init; }

    /// <summary>ISO 8601; when the items were actually fetched.</summary>
    public string FetchedAt { get; init; } = "";

    public string? Error { get; init; }
}

/// <summary>One measured quota = one mana bar. The unit of the contract.</summary>
public sealed record UsageItem
{
    public string Id { get; init; } = "";

    /// <summary>Open discriminator: <c>session</c> / <c>weekly</c> / <c>credits</c> / …</summary>
    public string Kind { get; init; } = "";
    public string Label { get; init; } = "";
    public string? Model { get; init; }
    public string? Scope { get; init; }

    /// <summary>Which readout the UI shows: <c>percent</c> or <c>amount</c>.</summary>
    public string Display { get; init; } = "percent";

    /// <summary>0–100; <c>null</c> only for uncapped items.</summary>
    public double? UsedPct { get; init; }
    public double? Used { get; init; }
    public double? Limit { get; init; }
    public string? Unit { get; init; }

    /// <summary>ISO 8601 instant the window resets; the UI formats it live.</summary>
    public string? ResetsAt { get; init; }

    /// <summary>Length of the resetting window in seconds; <c>null</c> = no window.</summary>
    public long? WindowSeconds { get; init; }

    /// <summary>This item's health: <c>ok</c> / <c>warn</c> / <c>exhausted</c>.</summary>
    public string Status { get; init; } = "";

    public Pace? Pace { get; init; }
}

/// <summary>Stateless pace hint (computed by the core).</summary>
public sealed record Pace
{
    /// <summary><c>ahead</c> / <c>on-track</c> / <c>behind</c>.</summary>
    public string State { get; init; } = "";
    public double DeltaPct { get; init; }
}
