namespace ManaBars.Client;

/// <summary>
/// The app-facing seam: build the invocation, run the sidecar through the injected
/// boundary, and hand back a parsed <see cref="SidecarOutcome"/>. Exit-code and
/// parsing policy (ADR 0004 / spec #27) live here:
///  - a spawn failure or non-zero exit is a hard <see cref="SidecarError"/> (no
///    envelope was produced);
///  - exit 0 is handed to <see cref="EnvelopeParser"/>, which enforces the rest.
/// </summary>
public sealed class SidecarClient
{
    private readonly ISidecarRunner _runner;

    public SidecarClient(ISidecarRunner runner)
    {
        _runner = runner;
    }

    public async Task<SidecarOutcome> FetchAsync(
        SidecarOptions options,
        CancellationToken cancellationToken = default)
    {
        var invocation = SidecarArgumentBuilder.Build(options);

        SidecarRun run;
        try
        {
            run = await _runner.RunAsync(invocation, cancellationToken);
        }
        catch (OperationCanceledException)
        {
            throw; // cancellation is the caller's concern, not a sidecar failure
        }
        catch (Exception ex)
        {
            return SidecarOutcome.Failure(
                new SidecarError(SidecarFailureKind.SpawnFailed, $"could not run the sidecar: {ex.Message}"));
        }

        if (run.ExitCode != 0)
        {
            // Non-zero = catastrophic: the sidecar could not produce an envelope
            // at all (a provider-level error still exits 0). stderr carries why.
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.NonZeroExit,
                    $"sidecar exited with code {run.ExitCode}",
                    run.StandardError,
                    run.ExitCode));
        }

        return EnvelopeParser.Parse(run.StandardOutput, run.StandardError);
    }
}
