using System.Globalization;

namespace ManaBars.Client;

/// <summary>
/// Live, time-relative text formatted in the UI from the snapshot's raw
/// timestamps. The non-resident sidecar can't keep "Resets in 2h 27m" /
/// "upd. 4m ago" current, so a resident UI re-derives them each tick (ADR 0007).
///
/// These reproduce the shared presenter's <c>format.ts</c> exactly — same rounding,
/// same short-vs-long-window split — and pull their literals from
/// <see cref="LiveTimeCatalog"/>, the C# mirror of the presenter's message catalog
/// (English by default, spec #46/#47), so the C# UI reads identically to GNOME for
/// the same locale. The static parts (readouts, severity, window hints) stay in
/// <see cref="WidgetView"/> and are rendered verbatim.
/// </summary>
public static class LiveTime
{
    private const long SecondsPerDay = 86_400;

    /// <summary>Windows longer than this read absolute + relative; shorter read relative-only.</summary>
    private const long ShortWindowSeconds = SecondsPerDay;

    /// <summary>
    /// The bar's reset line. Short windows: "Resets in 3h 12m". Long windows:
    /// "Resets Tue 00:00 · 4d 9h" (weekday + 24h clock in <paramref name="timeZone"/>,
    /// then the relative remainder), localized via <paramref name="culture"/> (English
    /// by default). Returns <c>null</c> when the item never resets or the timestamp is
    /// unparseable.
    /// </summary>
    public static string? FormatReset(
        string? resetsAt,
        long? windowSeconds,
        DateTimeOffset now,
        TimeZoneInfo timeZone,
        CultureInfo culture)
    {
        if (!TryParseInstant(resetsAt, out var reset))
        {
            return null;
        }

        var messages = LiveTimeCatalog.Get(culture);
        var remainingMs = (reset - now).TotalMilliseconds;
        var isLong = windowSeconds is { } w && w > ShortWindowSeconds;

        if (!isLong)
        {
            return LiveTimeCatalog.Fill(
                messages.ResetIn,
                new Dictionary<string, string> { ["rel"] = FormatHoursMinutes(remainingMs) });
        }

        var local = TimeZoneInfo.ConvertTime(reset, timeZone);
        var weekday = FormatWeekday(local, culture);
        // Weekday and clock both honor the locale, matching format.ts's Intl clock.
        var clock = local.ToString("HH:mm", culture);
        return LiveTimeCatalog.Fill(
            messages.ResetAt,
            new Dictionary<string, string>
            {
                ["weekday"] = weekday,
                ["clock"] = clock,
                ["rel"] = FormatDaysHours(remainingMs),
            });
    }

    /// <summary>"upd. 12s ago" from the oldest provider fetch; <c>null</c> age → "upd. —" (English default).</summary>
    public static string FormatFreshness(string? oldestFetchedAt, DateTimeOffset now, CultureInfo? culture = null)
    {
        var messages = LiveTimeCatalog.Get(culture);
        if (!TryParseInstant(oldestFetchedAt, out var fetched))
        {
            return messages.FreshnessNone;
        }

        return LiveTimeCatalog.Fill(
            messages.FreshnessAgo,
            new Dictionary<string, string> { ["age"] = FormatAge((now - fetched).TotalMilliseconds) });
    }

    /// <summary>
    /// <see cref="FormatFreshness(string?, DateTimeOffset, CultureInfo?)"/> against a whole
    /// snapshot: the least-fresh provider fetch drives the age, matching the presenter's
    /// freshness source.
    /// </summary>
    public static string FormatFreshness(UsageSnapshot snapshot, DateTimeOffset now, CultureInfo? culture = null)
    {
        string? oldest = null;
        foreach (var provider in snapshot.Providers)
        {
            if (string.IsNullOrEmpty(provider.FetchedAt))
            {
                continue;
            }

            // Ordinal compare mirrors the presenter; UTC ISO strings sort chronologically.
            if (oldest is null || string.CompareOrdinal(provider.FetchedAt, oldest) < 0)
            {
                oldest = provider.FetchedAt;
            }
        }

        return FormatFreshness(oldest, now, culture);
    }

    /// <summary>"3h 12m" (short reset). Sub-hour → "12m"; never negative.</summary>
    internal static string FormatHoursMinutes(double ms)
    {
        var totalMinutes = Math.Max(0, (long)Math.Round(ms / 60_000.0, MidpointRounding.AwayFromZero));
        var hours = totalMinutes / 60;
        var minutes = totalMinutes % 60;
        return hours > 0 ? $"{hours}h {minutes}m" : $"{minutes}m";
    }

    /// <summary>"4d 9h" (long reset relative part). Sub-day → "9h"; sub-hour → "12m".</summary>
    internal static string FormatDaysHours(double ms)
    {
        var totalHours = Math.Max(0, (long)Math.Floor(ms / 3_600_000.0));
        var days = totalHours / 24;
        var hours = totalHours % 24;
        if (days > 0)
        {
            return $"{days}d {hours}h";
        }

        if (hours > 0)
        {
            return $"{hours}h";
        }

        // Under an hour on a long window: "0h" reads as "already reset", so drop to
        // minutes the way the short-window relative text does.
        var minutes = Math.Max(0, (long)Math.Round(ms / 60_000.0, MidpointRounding.AwayFromZero));
        return $"{minutes}m";
    }

    /// <summary>"12s" / "5m" / "3h" / "2d" — coarsest whole unit; never negative.</summary>
    internal static string FormatAge(double ms)
    {
        var seconds = Math.Max(0, (long)Math.Floor(ms / 1000.0));
        if (seconds < 60)
        {
            return $"{seconds}s";
        }

        var minutes = seconds / 60;
        if (minutes < 60)
        {
            return $"{minutes}m";
        }

        var hours = minutes / 60;
        if (hours < 24)
        {
            return $"{hours}h";
        }

        return $"{hours / 24}d";
    }

    /// <summary>Localized short weekday, e.g. "Tue"/"mar" — the ICU trailing period stripped.</summary>
    private static string FormatWeekday(DateTimeOffset local, CultureInfo culture)
    {
        var raw = culture.DateTimeFormat.AbbreviatedDayNames[(int)local.DayOfWeek];
        return raw.EndsWith('.') ? raw[..^1] : raw;
    }

    /// <summary>Parse an ISO 8601 instant to a UTC-anchored offset; false when empty/invalid.</summary>
    private static bool TryParseInstant(string? value, out DateTimeOffset instant)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            instant = default;
            return false;
        }

        return DateTimeOffset.TryParse(
            value,
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind,
            out instant);
    }
}
