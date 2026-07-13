using System.Globalization;
using ManaBars.Client;
using Xunit;

namespace ManaBars.Client.Tests;

public class LiveTimeTests
{
    private static readonly DateTimeOffset Now =
        new(2026, 7, 11, 12, 0, 0, TimeSpan.Zero);

    private static readonly TimeZoneInfo Utc = TimeZoneInfo.Utc;
    private static readonly CultureInfo Es = new("es");
    private static readonly CultureInfo En = new("en");

    private static string? Reset(string? resetsAt, long? windowSeconds) =>
        LiveTime.FormatReset(resetsAt, windowSeconds, Now, Utc, Es);

    // ── Short windows (<= 1d): relative-only, "Reinicia en 3h 12m" ──────────────

    [Fact]
    public void Short_window_reads_relative_hours_and_minutes()
    {
        Assert.Equal("Reinicia en 3h 12m", Reset("2026-07-11T15:12:00.000Z", 18_000));
    }

    [Fact]
    public void Short_window_under_an_hour_drops_to_minutes()
    {
        Assert.Equal("Reinicia en 42m", Reset("2026-07-11T12:42:00.000Z", 18_000));
    }

    [Fact]
    public void A_reset_already_in_the_past_never_goes_negative()
    {
        Assert.Equal("Reinicia en 0m", Reset("2026-07-11T11:50:00.000Z", 18_000));
    }

    [Fact]
    public void A_window_of_exactly_one_day_is_still_short()
    {
        // isLong requires strictly greater than 1d.
        Assert.Equal("Reinicia en 2h 0m", Reset("2026-07-11T14:00:00.000Z", 86_400));
    }

    // ── Long windows (> 1d): absolute + relative, "Reinicia mar 00:00 · 2d 12h" ──

    [Fact]
    public void Long_window_reads_weekday_clock_and_days_hours()
    {
        // 2026-07-14 is a Tuesday → "mar"; 60h out from now → "2d 12h".
        Assert.Equal("Reinicia mar 00:00 · 2d 12h", Reset("2026-07-14T00:00:00.000Z", 604_800));
    }

    [Fact]
    public void Long_window_formats_the_clock_in_the_given_time_zone()
    {
        // Argentina is UTC-3, so 00:00Z reads as the previous day 21:00 → Monday "lun".
        var tz = TimeZoneInfo.CreateCustomTimeZone("art", TimeSpan.FromHours(-3), "ART", "ART");
        var text = LiveTime.FormatReset("2026-07-14T00:00:00.000Z", 604_800, Now, tz, Es);
        Assert.Equal("Reinicia lun 21:00 · 2d 12h", text);
    }

    [Fact]
    public void Reset_is_null_when_there_is_no_or_bad_timestamp()
    {
        Assert.Null(Reset(null, 18_000));
        Assert.Null(Reset("", 18_000));
        Assert.Null(Reset("not-a-date", 18_000));
    }

    // ── Freshness (Spanish, culture=es) ──────────────────────────────────────────

    [Theory]
    [InlineData("2026-07-11T11:59:48.000Z", "act. hace 12s")]
    [InlineData("2026-07-11T11:55:00.000Z", "act. hace 5m")]
    [InlineData("2026-07-11T09:00:00.000Z", "act. hace 3h")]
    [InlineData("2026-07-09T12:00:00.000Z", "act. hace 2d")]
    public void Freshness_uses_the_coarsest_whole_unit(string fetchedAt, string expected)
    {
        Assert.Equal(expected, LiveTime.FormatFreshness(fetchedAt, Now, Es));
    }

    [Fact]
    public void Freshness_is_a_dash_when_missing_or_unparseable()
    {
        Assert.Equal("act. —", LiveTime.FormatFreshness((string?)null, Now, Es));
        Assert.Equal("act. —", LiveTime.FormatFreshness("garbage", Now, Es));
    }

    [Fact]
    public void Snapshot_freshness_uses_the_least_fresh_provider()
    {
        var snapshot = new UsageSnapshot
        {
            Version = 1,
            GeneratedAt = Now.ToString("O"),
            Providers =
            [
                new ProviderUsage { Provider = "a", FetchedAt = "2026-07-11T11:59:00.000Z" }, // 1m
                new ProviderUsage { Provider = "b", FetchedAt = "2026-07-11T11:55:00.000Z" }, // 5m ← oldest
            ],
        };

        Assert.Equal("act. hace 5m", LiveTime.FormatFreshness(snapshot, Now, Es));
    }

    [Fact]
    public void Snapshot_freshness_is_a_dash_with_no_fetch_times()
    {
        var snapshot = new UsageSnapshot { Version = 1, Providers = [] };
        Assert.Equal("act. —", LiveTime.FormatFreshness(snapshot, Now, Es));
    }

    // ── English is the default (spec #46/#47) ─────────────────────────────────────

    [Fact]
    public void Reset_defaults_to_english_when_culture_is_english()
    {
        Assert.Equal(
            "Resets in 3h 12m",
            LiveTime.FormatReset("2026-07-11T15:12:00.000Z", 18_000, Now, Utc, En));
    }

    [Fact]
    public void Long_window_reads_english_weekday_clock_and_days_hours()
    {
        // 2026-07-14 is a Tuesday → "Tue"; 60h out → "2d 12h".
        Assert.Equal(
            "Resets Tue 00:00 · 2d 12h",
            LiveTime.FormatReset("2026-07-14T00:00:00.000Z", 604_800, Now, Utc, En));
    }

    [Fact]
    public void Freshness_defaults_to_english_when_no_culture_is_given()
    {
        // No culture argument → English default, matching the presenter's flipped default.
        Assert.Equal("upd. 12s ago", LiveTime.FormatFreshness("2026-07-11T11:59:48.000Z", Now));
        Assert.Equal("upd. —", LiveTime.FormatFreshness((string?)null, Now));
    }
}
