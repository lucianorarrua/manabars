using ManaBars.Client;

namespace ManaBars.Client.Tests;

/// <summary>Loads the canned envelope fixtures copied next to the test assembly.</summary>
internal static class Fixtures
{
    private static string Path(string name) =>
        System.IO.Path.Combine(AppContext.BaseDirectory, "Fixtures", name);

    public static string Read(string name) => File.ReadAllText(Path(name));

    public static string ValidEnvelope => Read("valid-envelope.json");
    public static string ErrorProviderEnvelope => Read("error-provider-envelope.json");
    public static string VersionMismatchEnvelope => Read("version-mismatch-envelope.json");
    public static string Malformed => Read("malformed.json");
}

/// <summary>
/// An in-memory <see cref="ISidecarRunner"/>: returns a canned run (or throws),
/// and records the invocation it was handed — so tests exercise the client with no
/// real process (spec #27).
/// </summary>
internal sealed class FakeSidecarRunner : ISidecarRunner
{
    private readonly SidecarRun? _run;
    private readonly Exception? _throw;

    private FakeSidecarRunner(SidecarRun? run, Exception? toThrow)
    {
        _run = run;
        _throw = toThrow;
    }

    public SidecarInvocation? LastInvocation { get; private set; }

    public static FakeSidecarRunner Returning(int exitCode, string stdout, string stderr = "") =>
        new(new SidecarRun(exitCode, stdout, stderr), null);

    public static FakeSidecarRunner Throwing(Exception ex) => new(null, ex);

    public Task<SidecarRun> RunAsync(SidecarInvocation invocation, CancellationToken cancellationToken = default)
    {
        LastInvocation = invocation;
        cancellationToken.ThrowIfCancellationRequested();
        if (_throw is not null)
        {
            throw _throw;
        }

        return Task.FromResult(_run!);
    }
}
