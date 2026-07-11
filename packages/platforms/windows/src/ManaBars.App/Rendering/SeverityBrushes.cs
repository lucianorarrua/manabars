using System.Windows.Media;

namespace ManaBars.App.Rendering;

/// <summary>
/// The presenter's severity palette (<c>green</c>/<c>orange</c>/<c>red</c>) as WPF
/// brushes, taken from the mockup / GNOME stylesheet: the readout/label text tone
/// and the (brighter) mana-bar fill tone per severity. Kept as strings-in so an
/// unknown future palette value falls back to green rather than throwing.
/// </summary>
public static class SeverityBrushes
{
    private static SolidColorBrush Frozen(string hex)
    {
        var brush = (SolidColorBrush)new BrushConverter().ConvertFromString(hex)!;
        brush.Freeze();
        return brush;
    }

    // Text/readout tone (severity-green/orange/red { color: … }).
    private static readonly SolidColorBrush TextGreen = Frozen("#2ec27e");
    private static readonly SolidColorBrush TextOrange = Frozen("#e5820a");
    private static readonly SolidColorBrush TextRed = Frozen("#f66151");

    // Bar-fill tone (.manabars-bar-fill.severity-… { background-color: … }).
    private static readonly SolidColorBrush FillGreen = Frozen("#57e389");
    private static readonly SolidColorBrush FillOrange = Frozen("#ffa348");
    private static readonly SolidColorBrush FillRed = Frozen("#f66151");

    public static SolidColorBrush Text(string? severity) => severity switch
    {
        "orange" => TextOrange,
        "red" => TextRed,
        _ => TextGreen,
    };

    public static SolidColorBrush Fill(string? severity) => severity switch
    {
        "orange" => FillOrange,
        "red" => FillRed,
        _ => FillGreen,
    };
}
