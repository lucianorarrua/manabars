using System.Windows;
using System.Windows.Interop;
using Wpf.Ui.Appearance;

namespace ManaBars.App.Services;

/// <summary>
/// Applies the theme preference. <c>auto</c> follows the Windows light/dark theme
/// and keeps following it at runtime (via <see cref="SystemThemeWatcher"/>);
/// <c>light</c>/<c>dark</c> force a fixed theme and stop following.
///
/// The watcher is pointed at a dedicated hidden helper window, never at the flyout:
/// <see cref="SystemThemeWatcher"/> re-applies WPF-UI's window theming (an opaque
/// Mica-fallback background) on every window message its target receives, which
/// would repaint the AllowsTransparency flyout as an opaque rectangle right after
/// the flyout re-asserts its transparency. A throwaway window absorbs that instead.
/// </summary>
public static class ThemeService
{
    private static Window? _watchWindow;

    public static void Apply(string? theme)
    {
        switch (theme)
        {
            case "light":
                Unwatch();
                ApplicationThemeManager.Apply(ApplicationTheme.Light);
                break;
            case "dark":
                Unwatch();
                ApplicationThemeManager.Apply(ApplicationTheme.Dark);
                break;
            default:
                // Unwatch first so repeated auto-applies (each settings commit /
                // theme toggle) don't stack duplicate hooks.
                Unwatch();
                ApplicationThemeManager.ApplySystemTheme();
                SystemThemeWatcher.Watch(WatchWindow());
                break;
        }
    }

    /// <summary>
    /// The hidden, never-shown top-level window the watcher hooks. It still receives
    /// the broadcast <c>WM_SETTINGCHANGE</c> that signals a Windows theme change, so
    /// "auto" keeps reacting — without letting the watcher touch the flyout.
    /// </summary>
    private static Window WatchWindow()
    {
        if (_watchWindow is null)
        {
            _watchWindow = new Window
            {
                Width = 0,
                Height = 0,
                WindowStyle = WindowStyle.None,
                ShowInTaskbar = false,
                ShowActivated = false,
                Visibility = Visibility.Hidden,
            };
            // Realize the HWND so the watcher can hook its WndProc without ever
            // showing the window.
            new WindowInteropHelper(_watchWindow).EnsureHandle();
        }

        return _watchWindow;
    }

    /// <summary>
    /// Best-effort unhook. <see cref="SystemThemeWatcher.UnWatch"/> throws if the
    /// target was never watched, so swallow that.
    /// </summary>
    private static void Unwatch()
    {
        if (_watchWindow is null)
        {
            return;
        }

        try
        {
            SystemThemeWatcher.UnWatch(_watchWindow);
        }
        catch
        {
            // Not currently watched — nothing to unhook.
        }
    }
}
