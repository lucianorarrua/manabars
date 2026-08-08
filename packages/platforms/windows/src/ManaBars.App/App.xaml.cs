using System.Globalization;
using System.Windows;
using System.Windows.Threading;
using H.NotifyIcon;
using ManaBars.App.Rendering;
using ManaBars.App.Resources;
using ManaBars.App.Services;
using ManaBars.App.ViewModels;
using ManaBars.App.Views;
using ManaBars.Client;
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

    private readonly SettingsStore _settingsStore = new();
    private AppConfig _config = new();
    private UsageService _usageService = null!;
    private TaskbarIcon _trayIcon = null!;
    private FlyoutWindow _flyout = null!;
    private FlyoutViewModel _flyoutViewModel = null!;
    private SettingsWindow? _settingsWindow;
    private DispatcherTimer _heartbeat = null!;
    private DispatcherTimer _liveTimer = null!;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        // Dev-only render-and-compare paths (AGENTS.md).
        if (e.Args is ["--render", var fixture, var outDir])
        {
            RunDevRender(outDir, () => Dev.DesignRender.Run(fixture, outDir));
            return;
        }

        if (e.Args is ["--render-settings", var settingsOut])
        {
            RunDevRender(settingsOut, () => Dev.DesignRender.RunSettings(settingsOut));
            return;
        }

        if (e.Args is ["--render-icon", var iconPath])
        {
            try
            {
                Dev.IconGenerator.Write(iconPath);
            }
            catch (Exception ex)
            {
                LogCrash(ex);
            }

            Shutdown();
            return;
        }

        if (e.Args is ["--selftest", var reportPath])
        {
            try
            {
                Dev.SelfTest.Run(reportPath);
            }
            catch (Exception ex)
            {
                LogCrash(ex);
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

        // A tray widget outlives its windows: closing the flyout or settings must
        // not exit the app — only the Exit menu (or autostart replacement) does.
        ShutdownMode = ShutdownMode.OnExplicitShutdown;

        _config = _settingsStore.Load();

        // Resolve the app's own native chrome (Settings/tray/flyout) in the configured
        // locale; the Strings resource looks up CurrentUICulture. English is default.
        ApplyUiCulture(_config.Locale);

        _usageService = new UsageService(() => _config);
        _usageService.Updated += OnUsageUpdated;

        // Claim MainWindow with the hidden host *before* any visible window exists:
        // WPF hands MainWindow to the first window constructed, and WPF-UI repaints
        // precisely that window opaquely on every theme apply. The flyout is
        // transparent, so it must never be the one.
        MainWindow = ThemeService.EnsureHostWindow();

        // Seed with the configured locale; each envelope then re-syncs it (#48).
        _flyoutViewModel = new FlyoutViewModel(TimeZoneInfo.Local, LiveTimeCatalog.ToCulture(_config.Locale));
        _flyout = new FlyoutWindow
        {
            DataContext = _flyoutViewModel,
        };
        _flyout.RefreshRequested += (_, _) => _ = _usageService.RefreshAsync(forceRefresh: true);
        // Refresh on open (respects the sidecar cache interval — cheap when warm).
        _flyout.Opened += (_, _) => _ = _usageService.RefreshAsync();
        _flyout.ThemeToggleRequested += (_, _) => ToggleTheme();
        _flyout.PreferencesRequested += (_, _) => OpenSettings();

        // Force the flyout's window handle now (without showing it) so it can reset
        // its own transparency after the theme is applied (see RestoreTransparency).
        new System.Windows.Interop.WindowInteropHelper(_flyout).EnsureHandle();

        // Apply the saved theme; "auto" follows Windows live via a hidden watch
        // window (kept off the flyout so it isn't repainted opaque).
        ThemeService.Apply(_config.Theme);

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

    /// <summary>Run a dev render action, log any failure, then shut down.</summary>
    private void RunDevRender(string outDir, Action render)
    {
        try
        {
            render();
        }
        catch (Exception ex)
        {
            System.IO.Directory.CreateDirectory(outDir);
            System.IO.File.WriteAllText(
                System.IO.Path.Combine(outDir, "render-error.txt"), ex.ToString());
        }

        Shutdown();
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

        var refresh = new System.Windows.Controls.MenuItem { Header = Strings.TrayRefreshAll };
        refresh.Click += (_, _) => _ = _usageService.RefreshAsync(forceRefresh: true);
        menu.Items.Add(refresh);

        var settings = new System.Windows.Controls.MenuItem { Header = Strings.TraySettings };
        settings.Click += (_, _) => OpenSettings();
        menu.Items.Add(settings);

        menu.Items.Add(new System.Windows.Controls.Separator());

        var exit = new System.Windows.Controls.MenuItem { Header = Strings.TrayExit };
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
                _trayIcon.ToolTipText = $"ManaBars — {Strings.TrayNoData}";
            }
        });
    }

    /// <summary>Open (or focus) the single settings window and wire its live/commit hooks.</summary>
    private void OpenSettings()
    {
        if (_settingsWindow is not null)
        {
            _settingsWindow.Activate();
            return;
        }

        var viewModel = new SettingsViewModel(_config, AutostartManager.IsEnabled());
        _settingsWindow = new SettingsWindow(viewModel);
        _settingsWindow.ThemeChangeRequested += (_, theme) => ThemeService.Apply(theme);
        _settingsWindow.AutostartChangeRequested += (_, enabled) => AutostartManager.SetEnabled(enabled);
        _settingsWindow.Committed += (_, config) => ApplySettings(config);
        _settingsWindow.Closed += (_, _) => _settingsWindow = null;
        _settingsWindow.Show();
        _settingsWindow.Activate();
    }

    /// <summary>Persist the edited config and apply it live (theme, heartbeat, re-poll).</summary>
    private void ApplySettings(AppConfig config)
    {
        _config = config;
        try
        {
            _settingsStore.Save(config);
        }
        catch (Exception ex)
        {
            LogCrash(ex); // a failed save shouldn't tear the app down.
        }

        // Re-resolve the native chrome in the chosen locale and rebuild the tray menu
        // so it re-localizes without a restart; the next poll re-localizes the baked
        // envelope + live-tick strings (#48). Already-open windows (this settings
        // window, the flyout) keep their current text until reopened.
        ApplyUiCulture(config.Locale);
        _trayIcon.ContextMenu = BuildTrayMenu();

        _heartbeat.Interval = TimeSpan.FromSeconds(config.EffectivePollIntervalSeconds);
        ThemeService.Apply(config.Theme);
        _ = _usageService.RefreshAsync(forceRefresh: true);
    }

    /// <summary>
    /// Point the process's UI culture at the chosen locale so the generated
    /// <see cref="Strings"/> resource resolves the matching <c>.resx</c> (English by
    /// default). Set on the default thread too so windows created later inherit it.
    /// </summary>
    private static void ApplyUiCulture(string locale)
    {
        var culture = LiveTimeCatalog.ToCulture(locale);
        CultureInfo.DefaultThreadCurrentUICulture = culture;
        Thread.CurrentThread.CurrentUICulture = culture;
    }

    /// <summary>
    /// The flyout's quick theme button: flip to an explicit light/dark (leaving
    /// "auto" only settable in the settings window) and persist.
    /// </summary>
    private void ToggleTheme()
    {
        var next = ApplicationThemeManager.GetAppTheme() == ApplicationTheme.Dark ? "light" : "dark";
        _config = _config with { Theme = next };
        ThemeService.Apply(next);
        try
        {
            _settingsStore.Save(_config);
        }
        catch (Exception ex)
        {
            LogCrash(ex);
        }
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
