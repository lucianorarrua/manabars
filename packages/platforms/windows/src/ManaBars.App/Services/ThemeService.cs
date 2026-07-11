using System.Windows;
using Wpf.Ui.Appearance;

namespace ManaBars.App.Services;

/// <summary>
/// Applies the theme preference. <c>auto</c> follows the Windows light/dark theme
/// and keeps following it at runtime (via <see cref="SystemThemeWatcher"/> on a
/// long-lived window); <c>light</c>/<c>dark</c> force a fixed theme and stop
/// following. The watch target is the (hidden but always-alive) flyout window, so
/// the app still reacts to theme changes without a visible main window.
/// </summary>
public static class ThemeService
{
    public static void Apply(string? theme, Window watchTarget)
    {
        switch (theme)
        {
            case "light":
                Unwatch(watchTarget);
                ApplicationThemeManager.Apply(ApplicationTheme.Light);
                break;
            case "dark":
                Unwatch(watchTarget);
                ApplicationThemeManager.Apply(ApplicationTheme.Dark);
                break;
            default:
                // Unwatch first so repeated auto-applies (each settings commit /
                // theme toggle) don't stack duplicate hooks on the same window.
                Unwatch(watchTarget);
                ApplicationThemeManager.ApplySystemTheme();
                SystemThemeWatcher.Watch(watchTarget);
                break;
        }
    }

    /// <summary>
    /// Best-effort unhook. <see cref="SystemThemeWatcher.UnWatch"/> throws if the
    /// window was never loaded (nothing is actively watched then), so guard on
    /// <see cref="FrameworkElement.IsLoaded"/> — the flyout may never have been shown.
    /// </summary>
    private static void Unwatch(Window watchTarget)
    {
        if (watchTarget.IsLoaded)
        {
            SystemThemeWatcher.UnWatch(watchTarget);
        }
    }
}
