using System.Globalization;
using System.Windows.Media;
using ManaBars.App.Rendering;
using ManaBars.Client;

namespace ManaBars.App.ViewModels;

/// <summary>
/// One provider as a collapsible accordion row: collapsed header = logo + name +
/// plan chip + header orb + remaining %; expanded = every item as a draining bar
/// (or the error text). Mirrors the GNOME popup renderer's structure.
/// </summary>
public sealed class ProviderRowViewModel : ObservableObject
{
    private bool _isExpanded;

    public ProviderRowViewModel(ProviderView provider, ProviderUsage? usage, bool isExpanded)
    {
        Id = provider.Id;
        Name = provider.Name;
        Plan = provider.Plan;
        IconGeometry = ProviderLogos.ForIcon(provider.IconId);
        SummaryReadout = provider.SummaryReadout;
        SummaryBrush = SeverityBrushes.Text(provider.SummaryColor);
        Stale = provider.Stale;
        StaleText = provider.StaleText;
        ErrorText = provider.ErrorText;
        _isExpanded = isExpanded;

        // The header orb mirrors the panel chip: same remaining level + severity.
        // Hidden on error (nothing to fill).
        HasError = !string.IsNullOrEmpty(provider.ErrorText);
        if (!HasError)
        {
            OrbImage = OrbRenderer.BuildImageSource(provider.OrbFillPct, provider.OrbColor);
        }

        var items = IndexItems(usage);
        Bars = provider.Bars
            .Select(bar => new BarViewModel(bar, items.GetValueOrDefault(bar.Id)))
            .ToList();
    }

    public string Id { get; }
    public string Name { get; }
    public string? Plan { get; }
    public bool HasPlan => !string.IsNullOrEmpty(Plan);
    public Geometry IconGeometry { get; }
    public ImageSource? OrbImage { get; }
    public string SummaryReadout { get; }
    public Brush SummaryBrush { get; }
    public bool Stale { get; }
    public string? StaleText { get; }
    public bool HasStale => Stale && !string.IsNullOrEmpty(StaleText);
    public string? ErrorText { get; }
    public bool HasError { get; }
    public IReadOnlyList<BarViewModel> Bars { get; }

    public bool IsExpanded
    {
        get => _isExpanded;
        set => SetProperty(ref _isExpanded, value);
    }

    public void Tick(DateTimeOffset now, TimeZoneInfo timeZone, CultureInfo culture)
    {
        foreach (var bar in Bars)
        {
            bar.Tick(now, timeZone, culture);
        }
    }

    private static Dictionary<string, UsageItem> IndexItems(ProviderUsage? usage)
    {
        var map = new Dictionary<string, UsageItem>(StringComparer.Ordinal);
        if (usage is null)
        {
            return map;
        }

        foreach (var item in usage.Items)
        {
            map[item.Id] = item;
        }

        return map;
    }
}
