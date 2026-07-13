using System.Text.Json;
using ManaBars.Client;
using Xunit;

namespace ManaBars.Client.Tests;

/// <summary>
/// The drift guard for the shared message catalog (spec #47): the C# live-tick
/// mirror in <see cref="LiveTimeCatalog"/> must stay keyed identically to the
/// presenter's catalog. If the presenter renames or drops a key the mirror still
/// uses, these tests fail — so the two sides can't silently diverge.
/// </summary>
public class LiveTimeCatalogParityTests
{
    /// <summary>The presenter's committed key manifest: <c>packages/presenter/messages.keys.json</c>.</summary>
    private static IReadOnlySet<string> PresenterKeys()
    {
        var path = LocateManifest();
        var json = File.ReadAllText(path);
        var keys = JsonSerializer.Deserialize<string[]>(json)
            ?? throw new InvalidOperationException($"Empty presenter key manifest at {path}.");
        return keys.ToHashSet(StringComparer.Ordinal);
    }

    [Fact]
    public void Mirror_keys_are_a_subset_of_the_presenter_catalog()
    {
        var presenter = PresenterKeys();
        var missing = LiveTimeCatalog.Keys.Where(k => !presenter.Contains(k)).ToList();

        Assert.True(
            missing.Count == 0,
            $"C# live-tick keys absent from the presenter catalog (drift): {string.Join(", ", missing)}. "
                + "Update the mirror to match packages/presenter/src/messages.ts.");
    }

    [Fact]
    public void Mirror_keys_map_one_to_one_onto_the_LiveMessages_record()
    {
        // Guard the internal contract: every declared key has a backing record field
        // and vice versa, so LiveTimeCatalog.Keys can't lie about what the mirror holds.
        var recordKeys = typeof(LiveMessages)
            .GetProperties()
            .Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name[1..])
            .ToHashSet(StringComparer.Ordinal);

        Assert.Equal(LiveTimeCatalog.Keys.ToHashSet(StringComparer.Ordinal), recordKeys);
    }

    [Fact]
    public void English_is_the_default_and_spanish_matches_the_mockup()
    {
        Assert.Equal("Resets in {rel}", LiveTimeCatalog.Get((string?)null).ResetIn);
        Assert.Equal("upd. —", LiveTimeCatalog.Get("en").FreshnessNone);
        Assert.Equal("Reinicia en {rel}", LiveTimeCatalog.Get("es").ResetIn);
        Assert.Equal("act. —", LiveTimeCatalog.Get("es-AR").FreshnessNone);
    }

    /// <summary>Walk up from the test's output dir to the repo and resolve the manifest.</summary>
    private static string LocateManifest()
    {
        const string relative = "packages/presenter/messages.keys.json";
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, relative);
            if (File.Exists(candidate))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        throw new FileNotFoundException(
            $"Could not locate '{relative}' walking up from {AppContext.BaseDirectory}.");
    }
}
