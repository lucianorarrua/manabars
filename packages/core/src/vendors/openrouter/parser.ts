import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { statusForPct } from "../../status.js";
import type { OpenRouterKeyResponse } from "./client.js";

/**
 * Normalize the auth/key response into a single credits item (USD). OpenRouter
 * reports credits *used* (`usage`) against an optional spending `limit`:
 *
 * - When `limit` is a positive number the key is capped, so we compute
 *   `usedPct = round(used / limit * 100)` (clamped to 0–100) and derive its
 *   status from the configured thresholds.
 * - When `limit` is null/absent the key is uncapped: no meaningful percentage,
 *   so `usedPct` and `limit` are null and the status is "ok" (spec: no false
 *   percentage / uncapped represented honestly).
 */
export function parseOpenRouterCredits(
  raw: OpenRouterKeyResponse,
  thresholds: Thresholds,
): UsageItem[] {
  const data = raw.data ?? {};
  const used = typeof data.usage === "number" && Number.isFinite(data.usage) ? data.usage : 0;
  const capped = typeof data.limit === "number" && Number.isFinite(data.limit) && data.limit > 0;

  const usedPct = capped ? clampPct(Math.round((used / (data.limit as number)) * 100)) : null;

  return [
    {
      id: "openrouter:credits",
      kind: "credits",
      label: "Credits",
      model: null,
      scope: null,
      display: "amount",
      usedPct,
      used,
      limit: capped ? (data.limit as number) : null,
      unit: "USD",
      resetsAt: null,
      // Credits are a spendable balance, not a resetting window — no duration.
      windowSeconds: null,
      status: usedPct === null ? "ok" : statusForPct(usedPct, thresholds),
    },
  ];
}

/** Keep a percentage within the 0–100 the bar fill expects. */
function clampPct(pct: number): number {
  if (pct < 0) return 0;
  if (pct > 100) return 100;
  return pct;
}
