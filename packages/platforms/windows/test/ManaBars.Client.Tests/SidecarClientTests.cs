using ManaBars.Client;
using Xunit;

namespace ManaBars.Client.Tests;

public class SidecarClientTests
{
    private static SidecarOptions BasicOptions() =>
        new() { Providers = ["anthropic"], PrincipalProvider = "anthropic" };

    [Fact]
    public async Task Exit0_with_a_valid_envelope_succeeds()
    {
        var runner = FakeSidecarRunner.Returning(0, Fixtures.ValidEnvelope, "manabars [info] ok");
        var client = new SidecarClient(runner);

        var outcome = await client.FetchAsync(BasicOptions());

        Assert.True(outcome.IsSuccess);
        Assert.Equal("Pro", outcome.Envelope!.Snapshot!.Providers[0].Plan);
    }

    [Fact]
    public async Task Nonzero_exit_is_a_catastrophic_failure_carrying_stderr()
    {
        var runner = FakeSidecarRunner.Returning(1, "", "fatal: boom");
        var client = new SidecarClient(runner);

        var outcome = await client.FetchAsync(BasicOptions());

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.NonZeroExit, outcome.Error!.Kind);
        Assert.Equal(1, outcome.Error.ExitCode);
        Assert.Equal("fatal: boom", outcome.Error.StandardError);
    }

    [Fact]
    public async Task A_spawn_exception_becomes_a_SpawnFailed_failure()
    {
        var runner = FakeSidecarRunner.Throwing(new FileNotFoundException("no sidecar here"));
        var client = new SidecarClient(runner);

        var outcome = await client.FetchAsync(BasicOptions());

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.SpawnFailed, outcome.Error!.Kind);
    }

    [Fact]
    public async Task Stderr_noise_alongside_a_valid_stdout_still_parses()
    {
        var runner = FakeSidecarRunner.Returning(
            0,
            Fixtures.ValidEnvelope,
            "manabars [warn] a\nmanabars [debug] b\n");
        var client = new SidecarClient(runner);

        var outcome = await client.FetchAsync(BasicOptions());

        Assert.True(outcome.IsSuccess);
    }

    [Fact]
    public async Task Cancellation_propagates_and_is_not_swallowed_as_a_failure()
    {
        var runner = FakeSidecarRunner.Returning(0, Fixtures.ValidEnvelope);
        var client = new SidecarClient(runner);
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => client.FetchAsync(BasicOptions(), cts.Token));
    }

    [Fact]
    public async Task Builds_the_expected_invocation_from_options()
    {
        var runner = FakeSidecarRunner.Returning(0, Fixtures.ValidEnvelope);
        var client = new SidecarClient(runner);

        await client.FetchAsync(new SidecarOptions
        {
            Providers = ["anthropic", "openai"],
            Refresh = ["anthropic"],
            PrincipalProvider = "anthropic",
            OrbWindow = "weekly",
            PanelMode = "compact",
            MinIntervalSeconds = 600,
            WarnPct = 70,
            ExhaustedPct = 90,
            CredentialPaths = new Dictionary<string, string> { ["anthropic"] = "/creds.json" },
            ApiKeys = new Dictionary<string, string> { ["openrouter"] = "sk-abc" },
            CacheDir = "/cache",
            TimeZone = "America/New_York",
            Locale = "es",
        });

        var args = runner.LastInvocation!.Arguments;
        Assert.Contains("--providers", args);
        Assert.Contains("anthropic,openai", args);
        Assert.Contains("--refresh", args);
        Assert.Contains("--orb-window", args);
        Assert.Contains("weekly", args);
        Assert.Contains("--min-interval-sec", args);
        Assert.Contains("600", args);
        Assert.Contains("--credential-path", args);
        Assert.Contains("anthropic=/creds.json", args);

        // API keys go via environment, never argv (kept off the process table).
        Assert.DoesNotContain("sk-abc", args);
        Assert.Equal("sk-abc", runner.LastInvocation.Environment["MANABARS_API_KEY_OPENROUTER"]);
    }
}
