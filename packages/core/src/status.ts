import type { ProviderStatus, Status, UsageItem } from "./contract.js";
import type { Thresholds } from "./config.js";

/** Map a fill percentage to a health status using the configured thresholds. */
export function statusForPct(usedPct: number, thresholds: Thresholds): Status {
  if (usedPct >= thresholds.exhaustedPct) return "exhausted";
  if (usedPct >= thresholds.warnPct) return "warn";
  return "ok";
}

const RANK: Record<Status, number> = { ok: 0, warn: 1, exhausted: 2 };

/** Roll a provider's items up to its worst item status; `ok` when it has none. */
export function rollUpStatus(items: UsageItem[]): ProviderStatus {
  let worst: Status = "ok";
  for (const item of items) {
    if (RANK[item.status] > RANK[worst]) worst = item.status;
  }
  return worst;
}
