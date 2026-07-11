using System.Diagnostics;
using System.Text;

namespace ManaBars.Client;

/// <summary>The sidecar's argv (without the executable) and extra environment.</summary>
public sealed record SidecarInvocation(
    IReadOnlyList<string> Arguments,
    IReadOnlyDictionary<string, string> Environment);

/// <summary>The captured result of one sidecar run.</summary>
public sealed record SidecarRun(int ExitCode, string StandardOutput, string StandardError);

/// <summary>
/// The process boundary — injected into <see cref="SidecarClient"/> so tests can
/// feed canned runs and never spawn a real process (spec #27: "process boundary
/// injected; no real spawn in tests").
/// </summary>
public interface ISidecarRunner
{
    Task<SidecarRun> RunAsync(SidecarInvocation invocation, CancellationToken cancellationToken = default);
}

/// <summary>
/// The production runner: spawns the bundled sidecar executable, passes config as
/// argv + env, and captures stdout/stderr separately so stdout stays a clean
/// single-envelope stream. Not exercised by unit tests (which inject a fake).
/// </summary>
public sealed class ProcessSidecarRunner : ISidecarRunner
{
    private readonly string _executablePath;

    public ProcessSidecarRunner(string executablePath)
    {
        _executablePath = executablePath;
    }

    public async Task<SidecarRun> RunAsync(
        SidecarInvocation invocation,
        CancellationToken cancellationToken = default)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = _executablePath,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };

        foreach (var arg in invocation.Arguments)
        {
            startInfo.ArgumentList.Add(arg);
        }

        foreach (var (key, value) in invocation.Environment)
        {
            startInfo.Environment[key] = value;
        }

        using var process = new Process { StartInfo = startInfo };
        process.Start();

        // Read both pipes concurrently before waiting, so a large stream on one
        // can't deadlock against a full pipe buffer on the other.
        var stdoutTask = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var stderrTask = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);

        var stdout = await stdoutTask;
        var stderr = await stderrTask;
        return new SidecarRun(process.ExitCode, stdout, stderr);
    }
}
