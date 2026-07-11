using System.Windows;
using System.Windows.Controls;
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

    public FlyoutWindow()
    {
        InitializeComponent();

        // Start far off-screen so the first show doesn't flash at (0,0) before it
        // is measured and anchored to the tray corner.
        WindowStartupLocation = WindowStartupLocation.Manual;
        Left = -10000;
        Top = -10000;
    }

    /// <summary>Raised by the footer "Actualizar todo" button (forces a full refresh).</summary>
    public event EventHandler? RefreshRequested;

    /// <summary>Raised when the flyout is opened, so the app can refresh on open.</summary>
    public event EventHandler? Opened;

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

    private void OnThemeToggleClick(object sender, RoutedEventArgs e)
    {
        // #28: a simple light/dark flip. #29 turns this into the persisted
        // light/dark/auto setting with a system-theme watcher.
        var next = ApplicationThemeManager.GetAppTheme() == ApplicationTheme.Dark
            ? ApplicationTheme.Light
            : ApplicationTheme.Dark;
        ApplicationThemeManager.Apply(next);
    }
}
