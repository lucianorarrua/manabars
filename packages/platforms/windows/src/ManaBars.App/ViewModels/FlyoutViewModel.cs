using System.Globalization;
using ManaBars.App.Resources;
using ManaBars.Client;

namespace ManaBars.App.ViewModels;

/// <summary>
/// The flyout body: the "MANABARS" header with live freshness, the provider
/// accordion, and the error banner when a whole sidecar run yields no envelope. It
/// is long-lived — <see cref="Update"/> rebuilds the rows from a fresh outcome
/// (preserving which providers are expanded), and <see cref="Tick"/> re-derives the
/// live time text between polls.
/// </summary>
public sealed class FlyoutViewModel : ObservableObject
{
    private readonly HashSet<string> _expanded = new(StringComparer.Ordinal);
    private readonly TimeZoneInfo _timeZone;
    // Seeded from the app's configured locale, then re-synced to each envelope's
    // resolved locale so the live-tick strings always match the baked view (#48).
    private CultureInfo _culture;

    private UsageSnapshot? _snapshot;
    private string _title = "MANABARS";
    // English-default seeds shown before the first envelope arrives; localized via the
    // app's UI culture (the baked envelope then overrides Title/RefreshLabel per #48).
    private string _freshnessText = Strings.FlyoutFreshnessPlaceholder;
    private string _refreshLabel = Strings.FlyoutRefreshDefault;
    private string? _errorMessage;
    private List<ProviderRowViewModel> _providers = new();

    public FlyoutViewModel(TimeZoneInfo timeZone, CultureInfo culture)
    {
        _timeZone = timeZone;
        _culture = culture;
    }

    public string Title
    {
        get => _title;
        private set => SetProperty(ref _title, value);
    }

    public string FreshnessText
    {
        get => _freshnessText;
        private set => SetProperty(ref _freshnessText, value);
    }

    public string RefreshLabel
    {
        get => _refreshLabel;
        private set => SetProperty(ref _refreshLabel, value);
    }

    public List<ProviderRowViewModel> Providers
    {
        get => _providers;
        private set => SetProperty(ref _providers, value);
    }

    /// <summary>Whole-run failure text (missing/unsupported sidecar); <c>null</c> when healthy.</summary>
    public string? ErrorMessage
    {
        get => _errorMessage;
        private set
        {
            if (SetProperty(ref _errorMessage, value))
            {
                OnPropertyChanged(nameof(HasError));
            }
        }
    }

    public bool HasError => !string.IsNullOrEmpty(ErrorMessage);

    /// <summary>Rebuild the flyout from a completed sidecar run.</summary>
    public void Update(SidecarOutcome outcome)
    {
        RememberExpansion();

        if (!outcome.IsSuccess || outcome.Envelope?.View is null || outcome.Envelope.Snapshot is null)
        {
            _snapshot = null;
            Providers = new List<ProviderRowViewModel>();
            ErrorMessage = DescribeError(outcome.Error);
            return;
        }

        ErrorMessage = null;
        var view = outcome.Envelope.View;
        var snapshot = outcome.Envelope.Snapshot;
        _snapshot = snapshot;
        // Re-derive live-tick strings in the same locale the sidecar rendered the
        // baked view with; a null (older sidecar) falls back to English (#48).
        _culture = LiveTimeCatalog.ToCulture(outcome.Envelope.Locale);

        Title = string.IsNullOrEmpty(view.Popup.Title) ? "MANABARS" : view.Popup.Title;
        if (!string.IsNullOrEmpty(view.Popup.RefreshLabel))
        {
            RefreshLabel = view.Popup.RefreshLabel;
        }

        var usageById = snapshot.Providers.ToDictionary(p => p.Provider, StringComparer.Ordinal);
        Providers = view.Popup.Providers
            .Select(p => new ProviderRowViewModel(p, usageById.GetValueOrDefault(p.Id), _expanded.Contains(p.Id)))
            .ToList();

        Tick(DateTimeOffset.Now);
    }

    /// <summary>Re-derive the freshness + per-bar reset text for the current instant.</summary>
    public void Tick(DateTimeOffset now)
    {
        if (_snapshot is not null)
        {
            FreshnessText = LiveTime.FormatFreshness(_snapshot, now, _culture);
        }

        foreach (var provider in Providers)
        {
            provider.Tick(now, _timeZone, _culture);
        }
    }

    private void RememberExpansion()
    {
        foreach (var provider in Providers)
        {
            if (provider.IsExpanded)
            {
                _expanded.Add(provider.Id);
            }
            else
            {
                _expanded.Remove(provider.Id);
            }
        }
    }

    private static string DescribeError(SidecarError? error)
    {
        if (error is null)
        {
            return Strings.ErrorGeneric;
        }

        return error.Kind switch
        {
            SidecarFailureKind.SpawnFailed => Strings.ErrorSpawnFailed,
            SidecarFailureKind.NonZeroExit => Strings.ErrorNonZeroExit,
            SidecarFailureKind.EmptyOutput => Strings.ErrorEmptyOutput,
            SidecarFailureKind.MalformedJson => Strings.ErrorMalformedJson,
            SidecarFailureKind.VersionMismatch => Strings.ErrorVersionMismatch,
            _ => Strings.ErrorGeneric,
        };
    }
}
