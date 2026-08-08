using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using ManaBars.App.ViewModels;
using Wpf.Ui.Appearance;

namespace ManaBars.App.Views;

/// <summary>
/// The tray flyout: a borderless, transparent, top-most Fluent card anchored to the
/// bottom-right work-area corner (by the tray). It hides when it loses focus, so a
/// click elsewhere dismisses it. The tray left-click routes through
/// <see cref="ToggleFromTray"/>, which guards the deactivate-then-reclick race that
/// would otherwise reopen it immediately.
/// </summary>
public partial class FlyoutWindow : Window
{
    // A tray click first deactivates the flyout (hiding it) and only then reports
    // the click; without this guard the toggle would immediately reopen it.
    private static readonly TimeSpan ReopenGuard = TimeSpan.FromMilliseconds(300);
    private DateTime _lastHidden = DateTime.MinValue;

    private const int DwmwaSystemBackdropType = 38;
    private const int DwmsbtNone = 1;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    public FlyoutWindow()
    {
        InitializeComponent();

        // Start far off-screen so the first show doesn't flash at (0,0) before it
        // is measured and anchored to the tray corner.
        WindowStartupLocation = WindowStartupLocation.Manual;
        Left = -10000;
        Top = -10000;

        // WPF-UI's theme apply repaints MainWindow's background/backdrop. The app
        // keeps the flyout out of that role (see ThemeService.EnsureHostWindow), but
        // re-assert transparency on every theme change anyway — belt and braces for
        // any path that still reaches this window.
        ApplicationThemeManager.Changed += OnApplicationThemeChanged;
    }

    private void OnApplicationThemeChanged(ApplicationTheme currentTheme, Color systemAccent) =>
        QueueRestoreTransparency();

    /// <summary>
    /// Re-assert transparency *after* WPF-UI has finished repainting, not before.
    /// <c>ApplicationThemeManager.Apply</c> raises <c>Changed</c> and only then calls
    /// <c>WindowBackgroundManager.UpdateBackground</c>, which in turn defers the
    /// backdrop to the window's <c>Loaded</c> event — so restoring synchronously from
    /// the event always runs too early and is immediately undone. Queueing at
    /// <see cref="DispatcherPriority.Loaded"/> puts the restore behind both.
    /// </summary>
    private void QueueRestoreTransparency() =>
        Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(RestoreTransparency));

    /// <summary>
    /// Reset the WPF background, the HWND composition-target background and the DWM
    /// system backdrop, undoing the opaque fill WPF-UI stamps when the theme is
    /// applied.
    /// </summary>
    private void RestoreTransparency()
    {
        Background = Brushes.Transparent;

        var handle = new WindowInteropHelper(this).Handle;
        if (handle == IntPtr.Zero)
        {
            return; // No HWND yet; the show-time restore will finish the job.
        }

        var source = PresentationSource.FromVisual(this) as HwndSource ?? HwndSource.FromHwnd(handle);
        if (source?.CompositionTarget is { } target)
        {
            target.BackgroundColor = Colors.Transparent;
        }

        // The actual cause of the opaque rectangle: WPF-UI asks DWM for a Mica
        // backdrop, and DWM cannot composite Mica through a layered
        // (AllowsTransparency) window — it fills the whole client area with the
        // backdrop's base colour instead, which is what surrounds the rounded card.
        // Only clearing the attribute removes it; resetting the WPF-side background
        // does nothing to it.
        var none = DwmsbtNone;
        _ = DwmSetWindowAttribute(handle, DwmwaSystemBackdropType, ref none, sizeof(int));
    }

    /// <summary>Raised by the footer "Refresh all" button (forces a full refresh).</summary>
    public event EventHandler? RefreshRequested;

    /// <summary>Raised when the flyout is opened, so the app can refresh on open.</summary>
    public event EventHandler? Opened;

    /// <summary>Raised by the footer theme button; the app flips + persists the theme.</summary>
    public event EventHandler? ThemeToggleRequested;

    /// <summary>Raised by the footer preferences button; the app opens the settings window.</summary>
    public event EventHandler? PreferencesRequested;

    /// <summary>Show if hidden, hide if shown — the tray left-click entry point.</summary>
    public void ToggleFromTray()
    {
        if (IsVisible)
        {
            HideFlyout();
            return;
        }

        if (DateTime.Now - _lastHidden < ReopenGuard)
        {
            return; // the click that just dismissed us; don't bounce back open.
        }

        ShowFlyout();
    }

    public void ShowFlyout()
    {
        Show();
        RestoreTransparency();
        // The first Show() raises Loaded, which is where WPF-UI's deferred backdrop
        // lands — so also restore behind it.
        QueueRestoreTransparency();
        // SizeToContent means the height is only known after a layout pass; place the
        // card against the corner once it has measured.
        UpdateLayout();
        Reposition();
        Activate();
        Opened?.Invoke(this, EventArgs.Empty);
    }

    public void HideFlyout()
    {
        Hide();
        _lastHidden = DateTime.Now;
    }

    private void Reposition()
    {
        var area = SystemParameters.WorkArea;
        Left = area.Right - Width;
        Top = area.Bottom - ActualHeight;
    }

    protected override void OnDeactivated(EventArgs e)
    {
        base.OnDeactivated(e);
        HideFlyout();
    }

    private void OnProviderHeaderClick(object sender, RoutedEventArgs e)
    {
        if (sender is FrameworkElement { DataContext: ProviderRowViewModel row })
        {
            row.IsExpanded = !row.IsExpanded;
            // Re-anchor: expanding/collapsing changes the height.
            UpdateLayout();
            Reposition();
        }
    }

    private void OnRefreshClick(object sender, RoutedEventArgs e) =>
        RefreshRequested?.Invoke(this, EventArgs.Empty);

    private void OnThemeToggleClick(object sender, RoutedEventArgs e) =>
        ThemeToggleRequested?.Invoke(this, EventArgs.Empty);

    private void OnPreferencesClick(object sender, RoutedEventArgs e)
    {
        // Close the flyout so it doesn't sit on top of the settings window.
        HideFlyout();
        PreferencesRequested?.Invoke(this, EventArgs.Empty);
    }
}
