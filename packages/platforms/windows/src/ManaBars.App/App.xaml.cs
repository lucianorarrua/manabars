using System.Globalization;
using System.Windows;
using System.Windows.Threading;
using H.NotifyIcon;
using ManaBars.App.Rendering;
using ManaBars.App.Services;
using ManaBars.App.ViewModels;
using ManaBars.App.Views;
using Wpf.Ui.Appearance;

namespace ManaBars.App;

/// <summary>
/// Composition root of the tray widget. Owns the tray orb, the flyout, the usage
/// service and the two timers (the heartbeat that respawns the sidecar, and the
/// light UI timer that keeps countdowns/freshness live between polls). #28 wires
/// the fixed default config; #29 swaps in persisted settings + a theme watcher.
/// </summary>
public partial class App : Application
{
    /// <summary>The tray orb is rendered at this pixel size, then downscaled by the shell.</summary>
    private const int OrbIconPixels = 64;

    private AppConfig _config = new();
    private UsageService _usageService = null!;
    private TaskbarIcon _trayIcon = null!;
    private FlyoutWindow _flyout = null!;
    private FlyoutViewModel _flyoutViewModel = null!;
    private DispatcherTimer _heartbeat = null!;
    private DispatcherTimer _liveTimer = null!;
    private CultureInfo _culture = CultureInfo.GetCultureInfo("es-ES");

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        // Dev-only render-and-compare path (AGENTS.md): --render <fixture.json> <outDir>.
        if (e.Args is ["--render", var fixture, var outDir])
        {
            try
            {
                Dev.DesignRender.Run(fixture, outDir);
            }
            catch (Exception ex)
            {
                System.IO.Directory.CreateDirectory(outDir);
                System.IO.File.WriteAllText(
                    System.IO.Path.Combine(outDir, "render-error.txt"), ex.ToString());
            }

            Shutdown();
            return;
        }

        // A resident tray widget should survive a transient UI-thread exception
        // (a bad poll, a rendering hiccup) rather than vanish; log it and keep
        // running. Non-UI-thread faults are still fatal but at least get logged.
        DispatcherUnhandledException += (_, args) =>
        {
            LogCrash(args.Exception);
            args.Handled = true;
        };
        AppDomain.CurrentDomain.UnhandledException += (_, args) =>
        {
            LogCrash(args.ExceptionObject as Exception);
        };

        // Follow the Windows light/dark theme by default (#29 adds the override).
        ApplicationThemeManager.ApplySystemTheme();

        _usageService = new UsageService(() => _config);
        _usageService.Updated += OnUsageUpdated;

        _flyoutViewModel = new FlyoutViewModel(TimeZoneInfo.Local, _culture);
        _flyout = new FlyoutWindow
        {
            DataContext = _flyoutViewModel,
        };
        _flyout.RefreshRequested += (_, _) => _ = _usageService.RefreshAsync(forceRefresh: true);
        // Refresh on open (respects the sidecar cache interval — cheap when warm).
        _flyout.Opened += (_, _) => _ = _usageService.RefreshAsync();

        CreateTrayIcon();

        // The UI timer keeps live text current only while the flyout is open, so an
        // idle resident app does no per-second work.
        _liveTimer = new DispatcherTimer(DispatcherPriority.Normal)
        {
            Interval = TimeSpan.FromSeconds(1),
        };
        _liveTimer.Tick += (_, _) => _flyoutViewModel.Tick(DateTimeOffset.Now);
        _flyout.IsVisibleChanged += (_, _) =>
        {
            if (_flyout.IsVisible)
            {
                _flyoutViewModel.Tick(DateTimeOffset.Now);
                _liveTimer.Start();
            }
            else
            {
                _liveTimer.Stop();
            }
        };

        _heartbeat = new DispatcherTimer(DispatcherPriority.Background)
        {
            Interval = TimeSpan.FromSeconds(_config.EffectivePollIntervalSeconds),
        };
        _heartbeat.Tick += (_, _) => _ = _usageService.RefreshAsync();
        _heartbeat.Start();

        // First poll right away so the orb fills in without waiting a heartbeat.
        _ = _usageService.RefreshAsync();
    }

    private void CreateTrayIcon()
    {
        _trayIcon = new TaskbarIcon
        {
            ToolTipText = "ManaBars",
            NoLeftClickDelay = true,
            MenuActivation = H.NotifyIcon.Core.PopupActivationMode.RightClick,
        };
        SetTrayOrb(0, "green");
        _trayIcon.TrayLeftMouseUp += (_, _) => _flyout.ToggleFromTray();
        _trayIcon.ContextMenu = BuildTrayMenu();
        _trayIcon.ForceCreate();
    }

    private System.Windows.Controls.ContextMenu BuildTrayMenu()
    {
        var menu = new System.Windows.Controls.ContextMenu();

        var refresh = new System.Windows.Controls.MenuItem { Header = "Actualizar todo" };
        refresh.Click += (_, _) => _ = _usageService.RefreshAsync(forceRefresh: true);
        menu.Items.Add(refresh);

        menu.Items.Add(new System.Windows.Controls.Separator());

        var exit = new System.Windows.Controls.MenuItem { Header = "Salir" };
        exit.Click += (_, _) => Shutdown();
        menu.Items.Add(exit);

        return menu;
    }

    private void OnUsageUpdated(object? sender, EventArgs e)
    {
        var outcome = _usageService.Latest;
        if (outcome is null)
        {
            return;
        }

        Dispatcher.Invoke(() =>
        {
            _flyoutViewModel.Update(outcome);

            var view = outcome.Envelope?.View;
            if (view is not null)
            {
                SetTrayOrb(view.Orb.FillPct, view.Orb.Color);
                _trayIcon.ToolTipText = $"ManaBars — {view.Orb.Readout}";
            }
            else
            {
                _trayIcon.ToolTipText = "ManaBars — sin datos";
            }
        });
    }

    /// <summary>Redraw the tray orb, disposing the previous icon.</summary>
    private void SetTrayOrb(double fillPct, string color)
    {
        var previous = _trayIcon.Icon;
        _trayIcon.Icon = TrayIconFactory.Create(fillPct, color, OrbIconPixels);
        previous?.Dispose();
    }

    private static void LogCrash(Exception? ex)
    {
        try
        {
            var dir = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ManaBars");
            System.IO.Directory.CreateDirectory(dir);
            System.IO.File.AppendAllText(
                System.IO.Path.Combine(dir, "crash.log"),
                $"{DateTime.Now:O}\n{ex}\n\n");
        }
        catch
        {
            // Nothing else to do if even logging fails.
        }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _heartbeat?.Stop();
        _liveTimer?.Stop();
        _trayIcon?.Dispose();
        base.OnExit(e);
    }
}
