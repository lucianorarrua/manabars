using ManaBars.Client;
using Xunit;

namespace ManaBars.Client.Tests;

public class EnvelopeParserTests
{
    [Fact]
    public void Parses_a_valid_envelope_into_typed_snapshot_and_view()
    {
        var outcome = EnvelopeParser.Parse(Fixtures.ValidEnvelope);

        Assert.True(outcome.IsSuccess);
        Assert.Null(outcome.Error);
        var envelope = outcome.Envelope!;
        Assert.Equal(1, envelope.Version);
        // The envelope carries the resolved locale so the live-tick catalog can match it (#48).
        Assert.Equal("es", envelope.Locale);

        var provider = Assert.Single(envelope.Snapshot!.Providers);
        Assert.Equal("anthropic", provider.Provider);
        Assert.Equal("Pro", provider.Plan);
        Assert.Equal(3, provider.Items.Count);

        // An amount item keeps its quantities.
        var credits = provider.Items.Single(i => i.Kind == "credits");
        Assert.Equal("amount", credits.Display);
        Assert.Equal(7.5, credits.Used);
        Assert.Equal(20, credits.Limit);
        Assert.Equal("USD", credits.Unit);
        Assert.Null(credits.UsedPct);

        // The view is populated and rendered verbatim by the UI.
        Assert.Equal("58%", envelope.View!.Orb.Readout);
        Assert.Equal("green", envelope.View.Orb.Color);
        var providerView = Assert.Single(envelope.View.Popup.Providers);
        Assert.Equal(3, providerView.Bars.Count);
    }

    [Fact]
    public void A_missing_locale_parses_as_null_for_the_english_fallback()
    {
        // An older sidecar (or any envelope without the additive field) still parses;
        // the client treats a null locale as English (#48).
        var outcome = EnvelopeParser.Parse(Fixtures.ErrorProviderEnvelope);

        Assert.True(outcome.IsSuccess);
        Assert.Null(outcome.Envelope!.Locale);
    }

    [Fact]
    public void A_provider_status_error_is_a_valid_envelope_not_a_client_failure()
    {
        var outcome = EnvelopeParser.Parse(Fixtures.ErrorProviderEnvelope);

        Assert.True(outcome.IsSuccess);
        var provider = Assert.Single(outcome.Envelope!.Snapshot!.Providers);
        Assert.Equal("error", provider.Status);
        Assert.False(string.IsNullOrEmpty(provider.Error));
        // The error surfaces in the view for the UI to render.
        Assert.False(string.IsNullOrEmpty(outcome.Envelope.View!.Popup.Providers[0].ErrorText));
    }

    [Fact]
    public void Malformed_json_is_a_typed_failure()
    {
        var outcome = EnvelopeParser.Parse(Fixtures.Malformed, "some stderr");

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.MalformedJson, outcome.Error!.Kind);
        Assert.Equal("some stderr", outcome.Error.StandardError);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   \n  ")]
    public void Empty_output_is_a_typed_failure(string stdout)
    {
        var outcome = EnvelopeParser.Parse(stdout);

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.EmptyOutput, outcome.Error!.Kind);
    }

    [Fact]
    public void A_version_mismatch_fails_but_still_attaches_the_parsed_envelope()
    {
        var outcome = EnvelopeParser.Parse(Fixtures.VersionMismatchEnvelope);

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.VersionMismatch, outcome.Error!.Kind);
        Assert.NotNull(outcome.Envelope);
        Assert.Equal(2, outcome.Envelope!.Version);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("42")]
    [InlineData("{ \"version\": 1 }")] // supported version, no snapshot / view
    [InlineData("{ \"version\": 1, \"snapshot\": {} }")] // supported version, no view
    public void Structurally_incomplete_supported_version_json_is_malformed(string stdout)
    {
        var outcome = EnvelopeParser.Parse(stdout);

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.MalformedJson, outcome.Error!.Kind);
    }

    [Fact]
    public void Version_is_checked_before_structure_so_drift_reads_as_a_mismatch()
    {
        // A future envelope that dropped/renamed snapshot/view under a new version
        // must report VersionMismatch, not a misleading MalformedJson.
        var outcome = EnvelopeParser.Parse("{ \"version\": 99 }");

        Assert.False(outcome.IsSuccess);
        Assert.Equal(SidecarFailureKind.VersionMismatch, outcome.Error!.Kind);
    }
}
