import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { clampPct, statusForPct } from "../../status.js";
import type { CopilotQuotaSnapshot, CopilotUserResponse } from "./client.js";

/** How a `quota_snapshots` bucket maps to an amount item. */
interface QuotaSpec {
  quotaId: string;
  id: string;
  kind: string;
  label: string;
  unit: string;
}

/**
 * The buckets we surface, primary first. `premium_interactions` is the monthly
 * premium-requests / AI-credits pool (the headline item). `chat` and
 * `completions` are emitted when present — capped on Free, uncapped on paid
 * plans — so uncapped dimensions are represented honestly rather than hidden.
 */
const QUOTA_SPECS: QuotaSpec[] = [
  { quotaId: "premium_interactions", id: "copilot:premium-requests", kind: "premium-requests", label: "Premium requests", unit: "requests" },
  { quotaId: "chat", id: "copilot:chat", kind: "chat", label: "Chat", unit: "messages" },
  { quotaId: "completions", id: "copilot:completions", kind: "completions", label: "Completions", unit: "completions" },
];

/**
 * Normalize the `copilot_internal/user` response into amount items. Each quota
 * bucket becomes a used/limit/unit item with the monthly `resetsAt`:
 *
 * - Capped bucket (finite positive `entitlement`, not `unlimited`): `used =
 *   entitlement − remaining`, `limit = entitlement`, `usedPct = round(used /
 *   limit * 100)` clamped 0–100, status from the thresholds.
 * - Uncapped bucket (`unlimited` true, or no finite cap): `used`, `limit`, and
 *   `usedPct` are null — no false bar (spec: uncapped represented honestly) —
 *   and the status is "ok".
 *
 * `windowSeconds` stays null: the reset is a real monthly date (`resetsAt`), and
 * we do not fake a fixed 30-day window, so there is no pace on a monthly pool.
 */
export function parseCopilotUsage(
  raw: CopilotUserResponse,
  thresholds: Thresholds,
  _now: Date,
): UsageItem[] {
  const snapshots = raw.quota_snapshots ?? {};
  const resetsAt = resetDateToIso(raw.quota_reset_date);
  const items: UsageItem[] = [];

  for (const spec of QUOTA_SPECS) {
    const snapshot = snapshots[spec.quotaId];
    if (!snapshot) continue;
    items.push(toQuotaItem(spec, snapshot, resetsAt, thresholds));
  }

  return items;
}

function toQuotaItem(
  spec: QuotaSpec,
  snapshot: CopilotQuotaSnapshot,
  resetsAt: string | null,
  thresholds: Thresholds,
): UsageItem {
  const entitlement =
    typeof snapshot.entitlement === "number" && Number.isFinite(snapshot.entitlement)
      ? snapshot.entitlement
      : null;
  const remaining =
    typeof snapshot.remaining === "number" && Number.isFinite(snapshot.remaining)
      ? snapshot.remaining
      : null;
  const capped = snapshot.unlimited !== true && entitlement !== null && entitlement > 0;

  let used: number | null = null;
  let limit: number | null = null;
  let usedPct: number | null = null;

  if (capped) {
    limit = entitlement;
    used = remaining !== null ? Math.round(entitlement - remaining) : null;
    if (used !== null) usedPct = clampPct(Math.round((used / entitlement) * 100));
  }

  return {
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    model: null,
    scope: null,
    display: "amount",
    usedPct,
    used,
    limit,
    unit: spec.unit,
    resetsAt,
    // A monthly pool resets on a real date, not a fixed-length rolling window.
    windowSeconds: null,
    status: usedPct === null ? "ok" : statusForPct(usedPct, thresholds),
  };
}

/**
 * Derive the display plan (Free / Pro / Pro+ / Business) from the response's
 * `copilot_plan` (or `access_type_sku`). Unknown non-empty values pass through
 * title-cased; a missing value yields null.
 */
export function deriveCopilotPlan(plan: string | null | undefined): string | null {
  if (!plan) return null;
  const known: Record<string, string> = {
    free: "Free",
    individual: "Pro",
    copilot_pro: "Pro",
    pro: "Pro",
    individual_pro: "Pro+",
    copilot_pro_plus: "Pro+",
    pro_plus: "Pro+",
    business: "Business",
    copilot_business: "Business",
    enterprise: "Enterprise",
    copilot_enterprise: "Enterprise",
  };
  const hit = known[plan.toLowerCase()];
  if (hit) return hit;
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

/**
 * Convert the `quota_reset_date` ("YYYY-MM-DD") to an ISO 8601 instant, or null
 * when absent/unparseable. A date-only string parses as UTC midnight.
 */
function resetDateToIso(date: string | null | undefined): string | null {
  if (typeof date !== "string" || date.length === 0) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
