using System.Globalization;
using System.Windows;
using System.Windows.Media;
using ManaBars.App.Rendering;
using ManaBars.Client;

namespace ManaBars.App.ViewModels;

/// <summary>
/// One mana bar in the flyout: a draining track (fill = remaining), label + colored
/// readout, and a live reset line. The reset text is re-derived from the snapshot
/// item's raw timestamp each UI tick (<see cref="Tick"/>), everything else is the
/// presenter's <see cref="BarView"/> verbatim.
/// </summary>
public sealed class BarViewModel : ObservableObject
{
    private readonly string? _resetsAt;
    private readonly long? _windowSeconds;
    private string? _resetText;

    public BarViewModel(BarView bar, UsageItem? item)
    {
        Label = bar.Label;
        Readout = bar.Readout;
        TextBrush = SeverityBrushes.Text(bar.Color);
        FillBrush = SeverityBrushes.Fill(bar.Color);
        WindowHint = bar.WindowHint;

        var pct = bar.FillPct is { } f ? Math.Clamp(f, 0, 100) : 0;
        FillStar = new GridLength(pct, GridUnitType.Star);
        RestStar = new GridLength(100 - pct, GridUnitType.Star);

        // Raw inputs the live formatter needs; seed with the presenter's snapshot-time
        // text so there's something to show before the first tick.
        _resetsAt = item?.ResetsAt;
        _windowSeconds = item?.WindowSeconds;
        _resetText = bar.ResetText;
    }

    public string Label { get; }
    public string Readout { get; }
    public Brush TextBrush { get; }
    public Brush FillBrush { get; }
    public string? WindowHint { get; }

    public GridLength FillStar { get; }
    public GridLength RestStar { get; }

    /// <summary>The live "Reinicia en …" line; <c>null</c> for items that never reset.</summary>
    public string? ResetText
    {
        get => _resetText;
        private set => SetProperty(ref _resetText, value);
    }

    public bool HasSub => !string.IsNullOrEmpty(ResetText) || !string.IsNullOrEmpty(WindowHint);

    /// <summary>Re-derive the reset countdown for the current instant.</summary>
    public void Tick(DateTimeOffset now, TimeZoneInfo timeZone, CultureInfo culture)
    {
        if (_resetsAt is null)
        {
            return; // no window: the presenter's (null) text stands.
        }

        ResetText = LiveTime.FormatReset(_resetsAt, _windowSeconds, now, timeZone, culture);
        OnPropertyChanged(nameof(HasSub));
    }
}
