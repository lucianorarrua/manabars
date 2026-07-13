/**
 * Pure formatting helpers for the presenter. Every string the UI shows is built
 * here so it can be asserted in Vitest without a running GNOME Shell. The literal
 * texts come from the typed message catalog (`messages.ts`) for the active locale
 * — no display string is hardcoded here — while numeric/unit/`Intl` interpolation
 * stays locale-aware below. The `es` catalog matches `design/mockup.html` exactly
 * (AGENTS.md fidelity rule).
 */

import type { ProviderStatus, Status } from "@manabars/core";
import { type Messages, fill } from "./messages.js";
import type { Severity } from "./types.js";

/** Map the core's health to the mockup's status palette. `error` reads as red. */
export function severityFromStatus(status: Status | ProviderStatus): Severity {
  switch (status) {
    case "ok":
      return "green";
    case "warn":
      return "orange";
    default:
      // "exhausted" and the provider-only "error" both surface as red.
      return "red";
  }
}

/** Clamp to the 0–100 the bars/orb fill within, rounded to a whole percent. */
export function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
/** Windows at or below this are "short" → relative-only reset text. */
const SHORT_WINDOW_SECONDS = SECONDS_PER_DAY;

/** "ventana 5h" / "window 7d" / "ventana 30m" — `null` when there is no window. */
export function windowHint(
  windowSeconds: number | null | undefined,
  messages: Messages,
): string | null {
  if (windowSeconds == null || !Number.isFinite(windowSeconds) || windowSeconds <= 0) return null;
  return fill(messages.windowHint, { len: formatWindowLength(windowSeconds) });
}

function formatWindowLength(seconds: number): string {
  if (seconds % SECONDS_PER_DAY === 0) return `${seconds / SECONDS_PER_DAY}d`;
  if (seconds % SECONDS_PER_HOUR === 0) return `${seconds / SECONDS_PER_HOUR}h`;
  return `${Math.round(seconds / 60)}m`;
}

/**
 * The reset line for a bar. Short windows read relative ("Reinicia en 3h 12m");
 * long ones read absolute + relative ("Reinicia dom 00:00 · 4d 9h"), per the
 * mockup. `null` when the item never resets (e.g. credits).
 */
export function resetText(args: {
  resetsAt: string | null;
  windowSeconds: number | null | undefined;
  now: Date;
  timeZone: string;
  locale: string;
  messages: Messages;
}): string | null {
  const { resetsAt, windowSeconds, now, timeZone, locale, messages } = args;
  if (!resetsAt) return null;
  const reset = new Date(resetsAt);
  if (Number.isNaN(reset.getTime())) return null;

  const remainingMs = reset.getTime() - now.getTime();
  const isLong = windowSeconds != null && windowSeconds > SHORT_WINDOW_SECONDS;

  if (!isLong) {
    return fill(messages.resetIn, { rel: formatHoursMinutes(remainingMs) });
  }
  const weekday = formatWeekday(reset, timeZone, locale);
  const clock = formatClock(reset, timeZone, locale);
  return fill(messages.resetAt, { weekday, clock, rel: formatDaysHours(remainingMs) });
}

/** "3h 12m" (short reset). Sub-hour → "12m"; never negative. */
export function formatHoursMinutes(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/** "3h12m" — the condensed variant the compact panel label uses. */
export function formatHoursMinutesCompact(ms: number): string {
  return formatHoursMinutes(ms).replace(/\s+/g, "");
}

/** "4d 9h" (long reset relative part). Sub-day → "9h"; sub-hour → "12m"; never negative. */
export function formatDaysHours(ms: number): string {
  const totalHours = Math.max(0, Math.floor(ms / 3600000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h`;
  // Under an hour on a long window: "0h" reads as "already reset", so drop to
  // minutes ("42m") the way the short-window relative text does.
  const minutes = Math.max(0, Math.round(ms / 60000));
  return `${minutes}m`;
}

/** Spanish short weekday, e.g. "dom" — ICU trailing period stripped. */
function formatWeekday(date: Date, timeZone: string, locale: string): string {
  const raw = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone }).format(date);
  return raw.replace(/\.$/, "");
}

/** "00:00" — 24-hour local clock. */
function formatClock(date: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(date);
}

/** "act. hace 12s" from the oldest provider fetch; `null` age → "act. —". */
export function freshnessText(
  oldestFetchedAt: string | null,
  now: Date,
  messages: Messages,
): string {
  if (!oldestFetchedAt) return messages.freshnessNone;
  const fetched = new Date(oldestFetchedAt);
  if (Number.isNaN(fetched.getTime())) return messages.freshnessNone;
  return fill(messages.freshnessAgo, { age: formatAge(now.getTime() - fetched.getTime()) });
}

/** "12s" / "5m" / "3h" / "2d" — coarsest whole unit; never negative. */
export function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/**
 * The bar's numeric readout. Percent items show "42%"; amount items show their
 * quantities ("$12.5", "$12.5 / $20", "3 / 5"); uncapped/unlimited items are
 * shown honestly as "Sin límite" rather than a fake full bar (spec story 16).
 */
export function amountReadout(args: {
  used: number | null | undefined;
  limit: number | null | undefined;
  unit: string | null | undefined;
  messages: Messages;
}): string {
  const { used, limit, unit, messages } = args;
  const hasUsed = typeof used === "number" && Number.isFinite(used);
  const hasLimit = typeof limit === "number" && Number.isFinite(limit);

  if (hasUsed && hasLimit) return `${formatQuantity(used, unit)} / ${formatQuantity(limit, unit)}`;
  if (hasLimit) return formatQuantity(limit, unit);
  if (hasUsed) return formatQuantity(used, unit);
  return messages.unlimited;
}

/**
 * The remaining-idiom readout for an amount item. When both used and limit are
 * known it shows what is *left* over the limit ("2 / 5", "$7.5 / $20"); a bare
 * balance ("$12.5") or an uncapped item ("Sin límite") is shown verbatim, since
 * a balance already *is* the remaining and an uncapped item has nothing to drain.
 */
export function remainingAmountReadout(args: {
  used: number | null | undefined;
  limit: number | null | undefined;
  unit: string | null | undefined;
  messages: Messages;
}): string {
  const { used, limit, unit } = args;
  const hasUsed = typeof used === "number" && Number.isFinite(used);
  const hasLimit = typeof limit === "number" && Number.isFinite(limit);

  if (hasUsed && hasLimit) {
    const remaining = Math.max(0, (limit as number) - (used as number));
    return `${formatQuantity(remaining, unit)} / ${formatQuantity(limit as number, unit)}`;
  }
  return amountReadout(args);
}

/** "$12.5" for USD, "3 msgs"-style otherwise; trailing-zero decimals trimmed. */
function formatQuantity(value: number, unit: string | null | undefined): string {
  const n = trimNumber(value);
  if (unit === "USD") return `$${n}`;
  if (!unit) return n;
  return `${n} ${unit}`;
}

/** Up to two decimals, trailing zeros removed: 12.5→"12.5", 20→"20", 12.34→"12.34". */
function trimNumber(value: number): string {
  return Number.parseFloat(value.toFixed(2)).toString();
}
