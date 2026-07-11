using ManaBars.Client;

namespace ManaBars.App.Services;

/// <summary>
/// Owns talking to the sidecar: it builds the invocation from the current
/// <see cref="AppConfig"/>, runs it through the injected <see cref="ISidecarRunner"/>
/// (the real one spawns the bundled exe), and publishes the latest
/// <see cref="SidecarOutcome"/>. A single in-flight guard keeps overlapping triggers
/// (heartbeat + flyout-open + "Actualizar todo") from spawning concurrent sidecars.
///
/// It is deliberately UI-agnostic: it raises <see cref="Updated"/> on completion and
/// the view marshals to the dispatcher. The process boundary is injected so this is
/// unit-testable without spawning anything.
/// </summary>
public sealed class UsageService
{
    private readonly Func<AppConfig> _config;
    private readonly ISidecarRunner? _runner;
    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <param name="config">Reads the current config at poll time (so #29 live edits apply).</param>
    /// <param name="runner">Injected process boundary; <c>null</c> = spawn the bundled exe.</param>
    public UsageService(Func<AppConfig> config, ISidecarRunner? runner = null)
    {
        _config = config;
        _runner = runner;
    }

    /// <summary>The most recent sidecar result, or <c>null</c> before the first poll.</summary>
    public SidecarOutcome? Latest { get; private set; }

    /// <summary>Raised after each completed poll (success or failure), on a worker thread.</summary>
    public event EventHandler? Updated;

    /// <summary>
    /// Run one poll. <paramref name="forceRefresh"/> force-freshes every configured
    /// provider (bypassing the sidecar cache), for "Actualizar todo". Overlapping
    /// calls are dropped: if a poll is already running this returns without spawning.
    /// </summary>
    public async Task RefreshAsync(bool forceRefresh = false, CancellationToken cancellationToken = default)
    {
        if (!await _gate.WaitAsync(0, cancellationToken))
        {
            return; // a poll is already in flight; let it publish.
        }

        try
        {
            Latest = await RunAsync(forceRefresh, cancellationToken);
        }
        finally
        {
            _gate.Release();
        }

        Updated?.Invoke(this, EventArgs.Empty);
    }

    private async Task<SidecarOutcome> RunAsync(bool forceRefresh, CancellationToken cancellationToken)
    {
        var config = _config();

        var runner = _runner;
        if (runner is null)
        {
            var executable = SidecarLocator.Locate();
            if (executable is null)
            {
                return SidecarOutcome.Failure(new SidecarError(
                    SidecarFailureKind.SpawnFailed,
                    "the bundled sidecar executable was not found next to the app"));
            }

            runner = new ProcessSidecarRunner(executable);
        }

        var client = new SidecarClient(runner);
        var refresh = forceRefresh ? config.Providers : Array.Empty<string>();
        return await client.FetchAsync(config.ToSidecarOptions(refresh), cancellationToken);
    }
}
