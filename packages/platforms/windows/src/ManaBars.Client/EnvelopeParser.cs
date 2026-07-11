using System.Text.Json;

namespace ManaBars.Client;

/// <summary>
/// Turns the sidecar's stdout into a <see cref="SidecarOutcome"/>. Every way the
/// text can be unusable — empty, malformed JSON, a version this client wasn't
/// built for, a structurally incomplete envelope — maps to a typed
/// <see cref="SidecarError"/> rather than an exception (spec #27).
/// </summary>
public static class EnvelopeParser
{
    /// <summary>The single envelope schema version this client understands.</summary>
    public const int SupportedVersion = 1;

    /// <summary>Parse a sidecar's stdout (its stderr is passed only for diagnostics).</summary>
    public static SidecarOutcome Parse(string standardOutput, string? standardError = null)
    {
        if (string.IsNullOrWhiteSpace(standardOutput))
        {
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.EmptyOutput,
                    "sidecar produced no output on stdout",
                    standardError));
        }

        SidecarEnvelope? envelope;
        try
        {
            envelope = JsonSerializer.Deserialize<SidecarEnvelope>(standardOutput, SidecarJson.Options);
        }
        catch (JsonException ex)
        {
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.MalformedJson,
                    $"could not parse sidecar envelope: {ex.Message}",
                    standardError));
        }

        // A bare `null` deserializes without throwing but is not an envelope.
        if (envelope is null)
        {
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.MalformedJson,
                    "sidecar output was not an envelope object",
                    standardError));
        }

        // Version is checked BEFORE structure: on a future contract drift the
        // snapshot/view shape may legitimately change, and the caller deserves the
        // clean "unsupported version" signal rather than a misleading "malformed".
        if (envelope.Version != SupportedVersion)
        {
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.VersionMismatch,
                    $"sidecar envelope version {envelope.Version} is unsupported (expected {SupportedVersion})",
                    standardError),
                envelope);
        }

        // A supported-version envelope must carry both halves to be usable.
        if (envelope.Snapshot is null || envelope.View is null)
        {
            return SidecarOutcome.Failure(
                new SidecarError(
                    SidecarFailureKind.MalformedJson,
                    "sidecar envelope is missing its snapshot or view",
                    standardError));
        }

        return SidecarOutcome.Success(envelope);
    }
}
