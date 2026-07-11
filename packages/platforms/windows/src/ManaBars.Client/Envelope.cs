using System.Text.Json;
using System.Text.Json.Serialization;

namespace ManaBars.Client;

/// <summary>
/// The sidecar's stdout contract: <c>{ version, snapshot, view }</c> (ADR 0007).
/// The WPF UI consumes <see cref="View"/>; <see cref="Snapshot"/> is shipped
/// alongside for the live-time re-derivation and future needs.
/// </summary>
public sealed record SidecarEnvelope
{
    public int Version { get; init; }
    public UsageSnapshot? Snapshot { get; init; }
    public WidgetView? View { get; init; }
}

/// <summary>Shared JSON settings for parsing sidecar output.</summary>
public static class SidecarJson
{
    /// <summary>
    /// camelCase keys (from the TS sidecar) matched case-insensitively onto the
    /// PascalCase records. <c>ReadCommentHandling</c>/trailing commas stay strict:
    /// the sidecar emits canonical JSON, so anything sloppy is genuinely malformed.
    /// </summary>
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
    };
}
