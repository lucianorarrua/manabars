using System.Globalization;
using System.Text.RegularExpressions;

namespace ManaBars.Client;

/// <summary>
/// The C# mirror of the presenter's message catalog (<c>packages/presenter/src/messages.ts</c>),
/// limited to the <b>live-tick</b> strings <see cref="LiveTime"/> re-derives each tick — the
/// static chrome (window hints, readouts, action labels) stays baked in the envelope and is
/// rendered verbatim. Keyed identically to the presenter catalog so a key-parity test can
/// fail on divergence (spec #47); English is the default (spec #46). The <c>es</c> templates
/// reproduce the mockup strings verbatim (AGENTS.md fidelity rule).
/// </summary>
public static partial class LiveTimeCatalog
{
    /// <summary>Default locale when none is configured — English (spec #46).</summary>
    public const string DefaultLocale = "en";

    /// <summary>
    /// The presenter catalog keys this mirror covers, camelCase to match the presenter's
    /// slugs. The parity test asserts these are a subset of the presenter's manifest and
    /// that they map one-to-one onto <see cref="LiveMessages"/>'s fields.
    /// </summary>
    public static readonly IReadOnlyList<string> Keys = new[]
    {
        "resetIn",
        "resetAt",
        "freshnessAgo",
        "freshnessNone",
    };

    private static readonly LiveMessages En = new(
        ResetIn: "Resets in {rel}",
        ResetAt: "Resets {weekday} {clock} · {rel}",
        FreshnessAgo: "upd. {age} ago",
        FreshnessNone: "upd. —");

    private static readonly LiveMessages Es = new(
        ResetIn: "Reinicia en {rel}",
        ResetAt: "Reinicia {weekday} {clock} · {rel}",
        FreshnessAgo: "act. hace {age}",
        FreshnessNone: "act. —");

    /// <summary>Resolve the live-tick messages for a culture, English by default.</summary>
    public static LiveMessages Get(CultureInfo? culture) =>
        IsSpanish(culture) ? Es : En;

    /// <summary>Resolve for a BCP-47 locale string, English by default.</summary>
    public static LiveMessages Get(string? locale) =>
        Get(ToCulture(locale));

    /// <summary>
    /// The <see cref="CultureInfo"/> the weekday/clock formatting should use for a locale,
    /// mirroring the presenter's <c>Intl</c> locale; falls back to English.
    /// </summary>
    public static CultureInfo ToCulture(string? locale)
    {
        if (string.IsNullOrWhiteSpace(locale))
        {
            return new CultureInfo(DefaultLocale);
        }

        try
        {
            return new CultureInfo(locale);
        }
        catch (CultureNotFoundException)
        {
            return new CultureInfo(DefaultLocale);
        }
    }

    /// <summary>Substitute <c>{name}</c> placeholders in a template, mirroring the presenter's <c>fill()</c>.</summary>
    public static string Fill(string template, IReadOnlyDictionary<string, string> vars) =>
        PlaceholderPattern().Replace(
            template,
            match =>
            {
                var name = match.Groups[1].Value;
                return vars.TryGetValue(name, out var value) ? value : match.Value;
            });

    private static bool IsSpanish(CultureInfo? culture) =>
        string.Equals(culture?.TwoLetterISOLanguageName, "es", StringComparison.OrdinalIgnoreCase);

    [GeneratedRegex(@"\{(\w+)\}")]
    private static partial Regex PlaceholderPattern();
}

/// <summary>
/// The live-tick message templates for a single locale. Fields map one-to-one onto
/// <see cref="LiveTimeCatalog.Keys"/> (camelCased) — the parity test enforces the mapping.
/// </summary>
public sealed record LiveMessages(
    string ResetIn,
    string ResetAt,
    string FreshnessAgo,
    string FreshnessNone);
