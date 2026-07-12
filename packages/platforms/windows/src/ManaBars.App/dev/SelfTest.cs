using System.IO;
using System.Text;
using ManaBars.App.Rendering;
using ManaBars.App.Services;
using ManaBars.App.ViewModels;

namespace ManaBars.App.Dev;

/// <summary>
/// Dev-only headless checks (<c>--selftest &lt;reportFile&gt;</c>) for the non-UI #29
/// logic that has real side effects — settings JSON round-trip, the autostart
/// registry key, and <see cref="SettingsViewModel.BuildConfig"/>. Writes a PASS/FAIL
/// report. Restores any state it touches (the Run key).
/// </summary>
internal static class SelfTest
{
    public static void Run(string reportPath)
    {
        var report = new StringBuilder();
        var ok = true;

        ok &= Check(report, "settings round-trip", SettingsRoundTrip);
        ok &= Check(report, "autostart toggle", AutostartToggle);
        ok &= Check(report, "BuildConfig overrides + enabled", BuildConfigLogic);
        ok &= Check(report, "orb animation produces motion", OrbAnimationMoves);

        report.Insert(0, ok ? "ALL PASS\n\n" : "FAILURES\n\n");
        Directory.CreateDirectory(Path.GetDirectoryName(reportPath)!);
        File.WriteAllText(reportPath, report.ToString());
    }

    private static bool Check(StringBuilder report, string name, Func<string?> test)
    {
        try
        {
            var failure = test();
            report.AppendLine(failure is null ? $"PASS  {name}" : $"FAIL  {name}: {failure}");
            return failure is null;
        }
        catch (Exception ex)
        {
            report.AppendLine($"FAIL  {name}: threw {ex.GetType().Name}: {ex.Message}");
            return false;
        }
    }

    private static string? SettingsRoundTrip()
    {
        var path = Path.Combine(Path.GetTempPath(), $"manabars-selftest-{Guid.NewGuid():N}.json");
        try
        {
            var store = new SettingsStore(path);
            var original = new AppConfig
            {
                Providers = new[] { "openai" },
                PrincipalProvider = "openai",
                OrbWindow = "weekly",
                PanelMode = "compact",
                Theme = "dark",
                PollIntervalSeconds = 600,
                CredentialPaths = new Dictionary<string, string> { ["openai"] = @"C:\custom\auth.json" },
            };
            store.Save(original);
            var loaded = store.Load();

            if (loaded.PrincipalProvider != "openai") return "principal not persisted";
            if (loaded.OrbWindow != "weekly") return "orb window not persisted";
            if (loaded.PanelMode != "compact") return "panel mode not persisted";
            if (loaded.Theme != "dark") return "theme not persisted";
            if (loaded.PollIntervalSeconds != 600) return "interval not persisted";
            if (!loaded.Providers.SequenceEqual(new[] { "openai" })) return "providers not persisted";
            if (!loaded.CredentialPaths.TryGetValue("openai", out var p) || p != @"C:\custom\auth.json")
            {
                return "credential path not persisted";
            }

            return null;
        }
        finally
        {
            File.Delete(path);
        }
    }

    private static string? AutostartToggle()
    {
        var wasEnabled = AutostartManager.IsEnabled();
        try
        {
            AutostartManager.SetEnabled(true);
            if (!AutostartManager.IsEnabled()) return "enable did not register";
            AutostartManager.SetEnabled(false);
            if (AutostartManager.IsEnabled()) return "disable did not remove";
            return null;
        }
        finally
        {
            AutostartManager.SetEnabled(wasEnabled); // restore prior state
        }
    }

    private static string? OrbAnimationMoves()
    {
        // Two animated frames at different phases must differ; a static orb would
        // produce identical pixels. (The resting frame is asserted equal to itself.)
        var frame0 = RenderOrb(0.0, animating: true);
        var frame1 = RenderOrb(1.4, animating: true);
        var restingA = RenderOrb(0.0, animating: false);
        var restingB = RenderOrb(9.9, animating: false);

        if (frame0.SequenceEqual(frame1)) return "animated frames at t=0 and t=1.4 are identical";
        if (!restingA.SequenceEqual(restingB)) return "resting frame is not stable across time";
        return null;
    }

    private static byte[] RenderOrb(double elapsed, bool animating)
    {
        const int size = 48;
        var drawing = OrbRenderer.BuildDrawing(84, "green", elapsed, animating);
        var visual = new System.Windows.Media.DrawingVisual();
        using (var dc = visual.RenderOpen())
        {
            dc.PushTransform(new System.Windows.Media.ScaleTransform(size / 200.0, size / 200.0));
            dc.DrawDrawing(drawing);
            dc.Pop();
        }

        var bmp = new System.Windows.Media.Imaging.RenderTargetBitmap(
            size, size, 96, 96, System.Windows.Media.PixelFormats.Pbgra32);
        bmp.Render(visual);
        var pixels = new byte[size * size * 4];
        bmp.CopyPixels(pixels, size * 4, 0);
        return pixels;
    }

    private static string? BuildConfigLogic()
    {
        var config = new AppConfig
        {
            Providers = new[] { "anthropic", "openai" },
            CredentialPaths = new Dictionary<string, string>(),
        };
        var vm = new SettingsViewModel(config, autostart: false);

        // Disable openai; give anthropic a custom path, leave the default elsewhere.
        var anthropic = vm.Providers.First(p => p.Id == "anthropic");
        var openai = vm.Providers.First(p => p.Id == "openai");
        anthropic.CredentialPath = @"D:\creds\claude.json";
        openai.Enabled = false;

        var built = vm.BuildConfig();

        if (!built.Providers.SequenceEqual(new[] { "anthropic" })) return "disabled provider still enabled";
        if (!built.CredentialPaths.TryGetValue("anthropic", out var ap) || ap != @"D:\creds\claude.json")
        {
            return "custom credential path not captured";
        }

        if (built.CredentialPaths.ContainsKey("openai")) return "default path wrongly stored as override";
        return null;
    }
}
