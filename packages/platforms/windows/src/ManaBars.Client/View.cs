namespace ManaBars.Client;

/// <summary>
/// The presenter's <c>WidgetView</c> as C# records — display-ready DATA the WPF
/// layer renders verbatim (ADR 0007). All display logic already ran in the shared
/// presenter; the UI never recomputes these. The one exception is the live,
/// time-relative text (<see cref="BarView.ResetText"/>, <see cref="PopupView.FreshnessText"/>),
/// which the sidecar cannot keep current and the UI re-derives from the snapshot
/// timestamps via <see cref="LiveTime"/>.
///
/// <c>color</c>/<c>strokeColor</c> are the presenter's severity palette
/// (<c>green</c>/<c>orange</c>/<c>red</c>), kept as strings so a future palette
/// value never throws at the boundary.
/// </summary>
public sealed record WidgetView
{
    public OrbView Orb { get; init; } = new();
    public string PanelText { get; init; } = "";
    public PopupView Popup { get; init; } = new();
}

/// <summary>The tray mana orb — fill, color and readout of the tracked window.</summary>
public sealed record OrbView
{
    public double FillPct { get; init; }
    public string Color { get; init; } = "";
    public string StrokeColor { get; init; } = "";
    public string Readout { get; init; } = "";
}

/// <summary>One mana bar in the flyout.</summary>
public sealed record BarView
{
    public string Id { get; init; } = "";
    public string Label { get; init; } = "";

    /// <summary>0–100 remaining; <c>null</c> for uncapped/balance-only items.</summary>
    public double? FillPct { get; init; }
    public string Color { get; init; } = "";
    public string Readout { get; init; } = "";

    /// <summary>Presenter's snapshot-time reset text. Stale for a resident UI —
    /// re-derive live with <see cref="LiveTime.FormatReset"/> from the matching
    /// snapshot item's <c>resetsAt</c>/<c>windowSeconds</c>.</summary>
    public string? ResetText { get; init; }

    /// <summary>"ventana 5h" / "ventana 7d"; static, safe to render verbatim.</summary>
    public string? WindowHint { get; init; }
}

/// <summary>One provider as a collapsible accordion row.</summary>
public sealed record ProviderView
{
    public string Id { get; init; } = "";
    public string Name { get; init; } = "";
    public string IconId { get; init; } = "";
    public double OrbFillPct { get; init; }
    public string OrbColor { get; init; } = "";
    public string SummaryReadout { get; init; } = "";
    public string SummaryColor { get; init; } = "";
    public string? Plan { get; init; }
    public bool Stale { get; init; }
    public string? StaleText { get; init; }
    public string? ErrorText { get; init; }
    public IReadOnlyList<BarView> Bars { get; init; } = [];
}

/// <summary>The flyout body. All chrome text is presenter-owned.</summary>
public sealed record PopupView
{
    public string Title { get; init; } = "";

    /// <summary>Presenter's snapshot-time freshness. Re-derive live with
    /// <see cref="LiveTime.FormatFreshness"/> for a resident UI.</summary>
    public string FreshnessText { get; init; } = "";
    public string RefreshLabel { get; init; } = "";
    public string PrefsLabel { get; init; } = "";
    public IReadOnlyList<ProviderView> Providers { get; init; } = [];
}
