using System.Collections.ObjectModel;
using System.Windows.Media;
using ManaBars.App.Rendering;
using ManaBars.App.Resources;
using ManaBars.App.Services;

namespace ManaBars.App.ViewModels;

/// <summary>A labeled choice for a settings combo box: what the user sees vs. the stored value.</summary>
public sealed record OptionItem(string Display, string Value);

/// <summary>One provider row in settings: on/off plus its credential-path override.</summary>
public sealed class ProviderSettingViewModel : ObservableObject
{
    private bool _enabled;
    private string _credentialPath;

    public ProviderSettingViewModel(KnownProvider provider, bool enabled, string credentialPath)
    {
        Id = provider.Id;
        Name = provider.Name;
        DefaultCredentialPath = provider.DefaultCredentialPath;
        _enabled = enabled;
        _credentialPath = credentialPath;
    }

    public string Id { get; }
    public string Name { get; }
    public string DefaultCredentialPath { get; }
    public Geometry IconGeometry => ProviderLogos.ForIcon(Id);

    public bool Enabled
    {
        get => _enabled;
        set => SetProperty(ref _enabled, value);
    }

    public string CredentialPath
    {
        get => _credentialPath;
        set => SetProperty(ref _credentialPath, value);
    }
}

/// <summary>
/// Backs the settings window. Seeded from the current <see cref="AppConfig"/>;
/// <see cref="BuildConfig"/> folds the edits back into a fresh immutable config the
/// app persists and applies live. Only credential paths that differ from the
/// provider default are stored as overrides.
/// </summary>
public sealed class SettingsViewModel : ObservableObject
{
    private string _principalProvider;
    private string _orbWindow;
    private string _panelMode;
    private string _theme;
    private string _locale;
    private int _pollIntervalSeconds;
    private bool _autostart;

    public SettingsViewModel(AppConfig config, bool autostart)
    {
        _principalProvider = config.PrincipalProvider;
        _orbWindow = config.OrbWindow;
        _panelMode = config.PanelMode;
        _theme = config.Theme;
        _locale = config.Locale;
        _pollIntervalSeconds = config.EffectivePollIntervalSeconds;
        _autostart = autostart;

        Providers = new ObservableCollection<ProviderSettingViewModel>(
            AppConfig.KnownProviders.Select(p => new ProviderSettingViewModel(
                p,
                config.IsProviderEnabled(p.Id),
                config.CredentialPaths.TryGetValue(p.Id, out var path) ? path : p.DefaultCredentialPath)));

        ProviderOptions = AppConfig.KnownProviders
            .Select(p => new OptionItem(p.Name, p.Id))
            .ToArray();
    }

    public IReadOnlyList<OptionItem> ProviderOptions { get; }

    public IReadOnlyList<OptionItem> OrbWindowOptions { get; } = new[]
    {
        new OptionItem(Strings.OrbWindowSession, "session"),
        new OptionItem(Strings.OrbWindowWeekly, "weekly"),
    };

    public IReadOnlyList<OptionItem> PanelModeOptions { get; } = new[]
    {
        new OptionItem(Strings.PanelModeIconPercent, "icon-percent"),
        new OptionItem(Strings.PanelModeIconOnly, "icon-only"),
        new OptionItem(Strings.PanelModeCompact, "compact"),
    };

    public IReadOnlyList<OptionItem> ThemeOptions { get; } = new[]
    {
        new OptionItem(Strings.ThemeAuto, "auto"),
        new OptionItem(Strings.ThemeLight, "light"),
        new OptionItem(Strings.ThemeDark, "dark"),
    };

    /// <summary>Language picker: the endonyms map to the persisted BCP-47 locale.</summary>
    public IReadOnlyList<OptionItem> LanguageOptions { get; } = new[]
    {
        new OptionItem(Strings.LanguageEnglish, "en"),
        new OptionItem(Strings.LanguageSpanish, "es"),
    };

    public ObservableCollection<ProviderSettingViewModel> Providers { get; }

    public string PrincipalProvider
    {
        get => _principalProvider;
        set => SetProperty(ref _principalProvider, value);
    }

    public string OrbWindow
    {
        get => _orbWindow;
        set => SetProperty(ref _orbWindow, value);
    }

    public string PanelMode
    {
        get => _panelMode;
        set => SetProperty(ref _panelMode, value);
    }

    public string Theme
    {
        get => _theme;
        set => SetProperty(ref _theme, value);
    }

    /// <summary>BCP-47 UI locale (<c>en</c>/<c>es</c>); persisted and drives the sidecar <c>--locale</c>.</summary>
    public string Locale
    {
        get => _locale;
        set => SetProperty(ref _locale, value);
    }

    /// <summary>Floor is enforced on save; the NumberBox also sets a minimum of 300.</summary>
    public int PollIntervalSeconds
    {
        get => _pollIntervalSeconds;
        set => SetProperty(ref _pollIntervalSeconds, value);
    }

    public bool Autostart
    {
        get => _autostart;
        set => SetProperty(ref _autostart, value);
    }

    public int MinPollIntervalSeconds => AppConfig.MinPollIntervalSeconds;

    /// <summary>Fold the edits into a fresh config (providers ordered as known).</summary>
    public AppConfig BuildConfig()
    {
        var enabled = AppConfig.KnownProviders
            .Where(p => Providers.First(v => v.Id == p.Id).Enabled)
            .Select(p => p.Id)
            .ToArray();

        var overrides = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var provider in Providers)
        {
            var path = provider.CredentialPath?.Trim();
            if (!string.IsNullOrEmpty(path) && path != provider.DefaultCredentialPath)
            {
                overrides[provider.Id] = path;
            }
        }

        return new AppConfig
        {
            Providers = enabled,
            PrincipalProvider = PrincipalProvider,
            OrbWindow = OrbWindow,
            PanelMode = PanelMode,
            Theme = Theme,
            Locale = Locale,
            PollIntervalSeconds = Math.Max(AppConfig.MinPollIntervalSeconds, PollIntervalSeconds),
            CredentialPaths = overrides,
        };
    }
}
