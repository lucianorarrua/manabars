import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { percentItem } from "../../item.js";
import { DAILY_WINDOW_SECONDS } from "../../pace.js";
import { clampPct } from "../../status.js";
import type { GoogleQuotaBucket, GoogleUsageResponse } from "./client.js";

/**
 * Normalize the raw Code Assist quota response into the contract's item list:
 * one daily window per bucket. The aggregate daily request quota flows through
 * as `google:daily`; a per-model bucket flows through as its own item
 * (`google:daily:<model>`), same granularity segmented by model (ADR 0001).
 * Buckets without a numeric `remainingFraction` are skipped.
 */
export function parseGoogleUsage(
  raw: GoogleUsageResponse,
  thresholds: Thresholds,
  now: Date,
): UsageItem[] {
  if (!Array.isArray(raw.buckets)) return [];
  return raw.buckets
    .map((bucket) => toDailyItem(bucket, thresholds, now))
    .filter((item): item is UsageItem => item !== null);
}

function toDailyItem(
  bucket: GoogleQuotaBucket,
  thresholds: Thresholds,
  now: Date,
): UsageItem | null {
  if (typeof bucket.remainingFraction !== "number" || !Number.isFinite(bucket.remainingFraction)) {
    return null;
  }

  const model = typeof bucket.modelId === "string" && bucket.modelId.length > 0 ? bucket.modelId : null;
  // The endpoint reports the fraction remaining; the bar shows what is used.
  // Round to 2 decimals to shed the floating-point noise of `1 − fraction`.
  const usedPct = clampPct(Math.round((1 - bucket.remainingFraction) * 10000) / 100);

  return percentItem({
    id: model ? `google:daily:${model}` : "google:daily",
    kind: "daily",
    label: model ? `Daily · ${model}` : "Daily",
    model,
    scope: model,
    usedPct,
    // Reset instant from the payload; the daily quota otherwise rolls over at
    // the next UTC midnight — inferred so pace + countdowns still work.
    resetsAt: typeof bucket.resetTime === "string" ? bucket.resetTime : inferDailyReset(now),
    thresholds,
    // The window name ("daily") implies a 24h duration; the endpoint omits it.
    windowSeconds: DAILY_WINDOW_SECONDS,
    now,
  });
}

/** The next UTC-midnight instant after `now`, as ISO 8601. */
function inferDailyReset(now: Date): string {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0);
  return new Date(next).toISOString();
}
