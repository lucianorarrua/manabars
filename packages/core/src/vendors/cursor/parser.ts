import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { percentItem } from "../../item.js";
import { clampPct, statusForPct } from "../../status.js";
import type { CursorUsageBundle } from "./client.js";

/**
 * Normalize Cursor's plan usage into the contract's item list, honoring both of
 * Cursor's billing models:
 *
 * - Request-based (legacy) accounts: the headline included-requests pool
 *   (`gpt-4.numRequests` used against `maxRequestUsage`) becomes a percent item
 *   `cursor:requests`. Skipped when the cap is absent/0 (usage-based accounts).
 * - Usage-based (new) accounts: month-to-date spend against the included USD
 *   budget becomes an amount item `cursor:usage`. Skipped when no budget is
 *   reported (request-based accounts). Uncapped budget → usedPct/limit null, no
 *   false bar (spec: uncapped represented honestly).
 *
 * Both carry the billing-cycle `resetsAt` (the start of month plus one calendar
 * month). `windowSeconds` stays null: the reset is a real monthly date, not a
 * fixed-length rolling window, so there is no fabricated pace (matches Copilot).
 */
export function parseCursorUsage(
  raw: CursorUsageBundle,
  thresholds: Thresholds,
  _now: Date,
): UsageItem[] {
  const resetsAt = billingCycleResetIso(raw.usage.startOfMonth);
  const items: UsageItem[] = [];

  const requests = toRequestsItem(raw, resetsAt, thresholds);
  if (requests) items.push(requests);

  const usage = toUsageDollarsItem(raw, resetsAt, thresholds);
  if (usage) items.push(usage);

  return items;
}

/** The included fast-requests pool as a percent item, or null when uncapped. */
function toRequestsItem(
  raw: CursorUsageBundle,
  resetsAt: string | null,
  thresholds: Thresholds,
): UsageItem | null {
  const bucket = raw.usage["gpt-4"];
  const cap = bucket?.maxRequestUsage;
  const used = bucket?.numRequests;
  if (typeof cap !== "number" || !Number.isFinite(cap) || cap <= 0) return null;
  if (typeof used !== "number" || !Number.isFinite(used)) return null;

  return percentItem({
    id: "cursor:requests",
    kind: "requests",
    label: "Included requests",
    usedPct: clampPct(Math.round((used / cap) * 100)),
    resetsAt,
    thresholds,
    // A monthly pool resets on a real date, not a fixed-length rolling window.
    windowSeconds: null,
  });
}

/** Month-to-date usage spend as a USD amount item, or null when not metered. */
function toUsageDollarsItem(
  raw: CursorUsageBundle,
  resetsAt: string | null,
  thresholds: Thresholds,
): UsageItem | null {
  const spend = raw.membership.usageBasedCurrentSpend;
  const limit = raw.membership.usageBasedLimit;
  if (typeof spend !== "number" || !Number.isFinite(spend)) return null;

  const capped = typeof limit === "number" && Number.isFinite(limit) && limit > 0;
  const usedPct = capped ? clampPct(Math.round((spend / (limit as number)) * 100)) : null;

  return {
    id: "cursor:usage",
    kind: "usage",
    label: "Usage",
    model: null,
    scope: null,
    display: "amount",
    usedPct,
    used: spend,
    limit: capped ? (limit as number) : null,
    unit: "USD",
    resetsAt,
    windowSeconds: null,
    status: usedPct === null ? "ok" : statusForPct(usedPct, thresholds),
  };
}

/**
 * Derive the display plan (Hobby / Pro / Pro+ / Ultra) from `membershipType`.
 * "free" is Cursor's Hobby tier. Unknown non-empty values pass through
 * title-cased; a missing value yields null (no invented plan).
 */
export function deriveCursorPlan(membershipType: string | null | undefined): string | null {
  if (!membershipType) return null;
  const known: Record<string, string> = {
    free: "Hobby",
    hobby: "Hobby",
    pro: "Pro",
    pro_trial: "Pro",
    free_trial: "Pro",
    pro_plus: "Pro+",
    "pro+": "Pro+",
    ultra: "Ultra",
    enterprise: "Enterprise",
    team: "Team",
  };
  const hit = known[membershipType.toLowerCase()];
  if (hit) return hit;
  return membershipType.charAt(0).toUpperCase() + membershipType.slice(1);
}

/**
 * The billing cycle resets one calendar month after `startOfMonth`. Returns null
 * when the start is absent/unparseable.
 */
function billingCycleResetIso(startOfMonth: string | null | undefined): string | null {
  if (typeof startOfMonth !== "string" || startOfMonth.length === 0) return null;
  const start = new Date(startOfMonth);
  if (Number.isNaN(start.getTime())) return null;
  const reset = new Date(start);
  reset.setUTCMonth(reset.getUTCMonth() + 1);
  return reset.toISOString();
}
