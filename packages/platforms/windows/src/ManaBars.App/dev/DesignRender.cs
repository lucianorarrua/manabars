using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ManaBars.App.Services;
using ManaBars.App.ViewModels;
using ManaBars.App.Views;
using ManaBars.Client;
using Wpf.Ui.Appearance;

namespace ManaBars.App.Dev;

/// <summary>
/// Dev-only harness (invoked with <c>--render &lt;fixture.json&gt; &lt;outDir&gt;</c>): renders
/// the real <see cref="FlyoutWindow"/> + view models from a canned envelope to PNGs
/// (light + dark), for the AGENTS.md render-and-compare workflow. Not part of the
/// shipped tray flow.
/// </summary>
internal static class DesignRender
{
    public static void Run(string fixturePath, string outDir)
    {
        var json = File.ReadAllText(fixturePath);
        var outcome = EnvelopeParser.Parse(json);
        if (!outcome.IsSuccess)
        {
            throw new InvalidOperationException($"fixture did not parse: {outcome.Error?.Message}");
        }

        Directory.CreateDirectory(outDir);
        var now = DateTimeOffset.Parse(
            outcome.Envelope!.Snapshot!.GeneratedAt,
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind);
        var culture = CultureInfo.GetCultureInfo("es-ES");

        RenderTheme(ApplicationTheme.Light, "flyout-light.png", Color.FromRgb(0xE8, 0xE8, 0xE8), outcome, now, culture, outDir);
        RenderTheme(ApplicationTheme.Dark, "flyout-dark.png", Color.FromRgb(0x20, 0x20, 0x20), outcome, now, culture, outDir);
    }

    /// <summary>Render the settings window (both themes) for the render-and-compare.</summary>
    public static void RunSettings(string outDir)
    {
        Directory.CreateDirectory(outDir);
        RenderSettingsTheme(ApplicationTheme.Light, "settings-light.png", outDir);
        RenderSettingsTheme(ApplicationTheme.Dark, "settings-dark.png", outDir);
    }

    private static void RenderSettingsTheme(ApplicationTheme theme, string fileName, string outDir)
    {
        ApplicationThemeManager.Apply(theme);

        // The real FluentWindow paints its own Mica/theme backdrop, which a visual
        // RenderTargetBitmap can't capture; composite over the theme's base color so
        // the PNG reads like the running window.
        var background = theme == ApplicationTheme.Dark
            ? Color.FromRgb(0x20, 0x20, 0x20)
            : Color.FromRgb(0xF3, 0xF3, 0xF3);

        var vm = new SettingsViewModel(new AppConfig(), autostart: false);
        var window = new SettingsWindow(vm)
        {
            WindowStartupLocation = WindowStartupLocation.Manual,
            Left = -10000,
            Top = 0,
            // Tall enough that the whole scrollable content (incl. the Providers
            // section) shows in one shot rather than clipping at the ScrollViewer.
            Height = 940,
            ShowActivated = false,
        };
        window.Show();
        window.UpdateLayout();

        var width = (int)Math.Ceiling(window.Width);
        var height = (int)Math.Ceiling(window.Height);

        var content = (FrameworkElement)window.Content;
        content.Measure(new Size(width, height));
        content.Arrange(new Rect(0, 0, width, height));
        content.UpdateLayout();

        var rendered = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        rendered.Render(content);

        var composed = new DrawingVisual();
        using (var dc = composed.RenderOpen())
        {
            dc.DrawRectangle(new SolidColorBrush(background), null, new Rect(0, 0, width, height));
            dc.DrawImage(rendered, new Rect(0, 0, width, height));
        }

        var bmp = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        bmp.Render(composed);

        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bmp));
        using (var stream = File.Create(Path.Combine(outDir, fileName)))
        {
            encoder.Save(stream);
        }

        window.Close();
    }

    private static void RenderTheme(
        ApplicationTheme theme,
        string fileName,
        Color pageBackground,
        SidecarOutcome outcome,
        DateTimeOffset now,
        CultureInfo culture,
        string outDir)
    {
        ApplicationThemeManager.Apply(theme);

        var vm = new FlyoutViewModel(TimeZoneInfo.Local, culture);
        vm.Update(outcome);
        foreach (var provider in vm.Providers)
        {
            provider.IsExpanded = true; // show every bar for the comparison shot
        }

        vm.Tick(now);

        var window = new FlyoutWindow
        {
            DataContext = vm,
            WindowStartupLocation = WindowStartupLocation.Manual,
            Left = -10000,
            Top = 0,
            ShowActivated = false,
        };
        window.Show();
        window.UpdateLayout();

        var content = (FrameworkElement)window.Content;
        content.Measure(new Size(window.Width, double.PositiveInfinity));
        content.Arrange(new Rect(new Size(window.Width, content.DesiredSize.Height)));
        content.UpdateLayout();

        var width = (int)Math.Ceiling(content.ActualWidth);
        var height = (int)Math.Ceiling(content.ActualHeight);

        var flyout = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        flyout.Render(content);

        // Composite over a neutral page background (like the mockup page) so the
        // shadow and rounded corners read against something.
        var composed = new DrawingVisual();
        using (var dc = composed.RenderOpen())
        {
            dc.DrawRectangle(new SolidColorBrush(pageBackground), null, new Rect(0, 0, width, height));
            dc.DrawImage(flyout, new Rect(0, 0, width, height));
        }

        var final = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        final.Render(composed);

        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(final));
        using var stream = File.Create(Path.Combine(outDir, fileName));
        encoder.Save(stream);

        window.Close();
    }
}
