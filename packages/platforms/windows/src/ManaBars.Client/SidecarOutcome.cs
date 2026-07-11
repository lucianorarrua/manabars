namespace ManaBars.Client;

/// <summary>Why a sidecar run failed to yield a usable envelope.</summary>
public enum SidecarFailureKind
{
    /// <summary>The process could not be started (missing binary, OS error).</summary>
    SpawnFailed,

    /// <summary>The sidecar exited non-zero: no envelope was produced (ADR 0004).</summary>
    NonZeroExit,

    /// <summary>Exit 0 but stdout was empty/whitespace — nothing to parse.</summary>
    EmptyOutput,

    /// <summary>stdout was not valid envelope JSON.</summary>
    MalformedJson,

    /// <summary>The envelope's <c>version</c> is not one this client supports.</summary>
    VersionMismatch,
}

/// <summary>A structured failure, with the diagnostic context the UI can surface.</summary>
public sealed record SidecarError(
    SidecarFailureKind Kind,
    string Message,
    string? StandardError = null,
    int? ExitCode = null);

/// <summary>
/// The result of a sidecar run: either a parsed <see cref="SidecarEnvelope"/> or a
/// <see cref="SidecarError"/>. On a version mismatch the parsed envelope is still
/// attached (for diagnostics), but <see cref="IsSuccess"/> is <c>false</c>.
///
/// A provider whose <c>status</c> is <c>"error"</c> is NOT a failure here — that is
/// a valid envelope carrying per-provider error data the UI renders. Only a run
/// that produced no usable envelope is a <see cref="SidecarError"/>.
/// </summary>
public sealed class SidecarOutcome
{
    private SidecarOutcome(SidecarEnvelope? envelope, SidecarError? error)
    {
        Envelope = envelope;
        Error = error;
    }

    public SidecarEnvelope? Envelope { get; }
    public SidecarError? Error { get; }

    public bool IsSuccess => Error is null;

    public static SidecarOutcome Success(SidecarEnvelope envelope) => new(envelope, null);

    public static SidecarOutcome Failure(SidecarError error, SidecarEnvelope? envelope = null) =>
        new(envelope, error);
}
