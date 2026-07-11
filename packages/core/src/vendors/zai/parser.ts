import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { percentItem } from "../../item.js";
import { SESSION_WINDOW_SECONDS, WEEKLY_WINDOW_SECONDS } from "../../pace.js";
import { clampPct } from "../../status.js";
import type { ZaiQuotaLimit, ZaiUsageResponse } from "./client.js";

/**
 * Which token quota windows map to a mana bar and how to find them. The GLM
 * Coding Plan reports token quotas as `TOKENS_LIMIT` entries keyed by `unit`
 * (3 = the 5-hour rolling prompt window, 6 = the weekly window). The endpoint
 * omits the window length, so — like the Anthropic adapter — we infer it per
 * window (5h → session, weekly). Adding a window is one row here. The
 * `TIME_LIMIT` (MCP/tool call) quota is a different, monthly count and is not a
 * coding-plan prompt window, so it is intentionally not mapped.
 */
interface WindowSpec {
  quotaType: string;
  unit: number;
  id: string;
  kind: string;
  label: string;
  windowSeconds: number;
}

const WINDOW_SPECS: WindowSpec[] = [
  { quotaType: "TOKENS_LIMIT", unit: 3, id: "zai:5h", kind: "session", label: "Session", windowSeconds: SESSION_WINDOW_SECONDS },
  { quotaType: "TOKENS_LIMIT", unit: 6, id: "zai:weekly", kind: "weekly", label: "Weekly", windowSeconds: WEEKLY_WINDOW_SECONDS },
];

/**
 * Normalize the raw quota/limit response into the contract's item list: one
 * percentage window per reported token quota, each with pace computed against
 * `now`. Windows the payload omits (or that carry no percentage) are skipped.
 */
export function parseZaiUsage(
  raw: ZaiUsageResponse,
  thresholds: Thresholds,
  now: Date,
): UsageItem[] {
  const limits = raw.data?.limits ?? [];
  const items: UsageItem[] = [];

  for (const spec of WINDOW_SPECS) {
    const limit = limits.find((l) => l.type === spec.quotaType && l.unit === spec.unit);
    const item = toWindowItem(spec, limit, thresholds, now);
    if (item) items.push(item);
  }

  return items;
}

function toWindowItem(
  spec: WindowSpec,
  limit: ZaiQuotaLimit | undefined,
  thresholds: Thresholds,
  now: Date,
): UsageItem | null {
  if (!limit || typeof limit.percentage !== "number") return null;

  return percentItem({
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    usedPct: clampPct(Math.round(limit.percentage)),
    resetsAt: msToIso(limit.nextResetTime),
    thresholds,
    windowSeconds: spec.windowSeconds,
    now,
  });
}

/** Convert a millisecond-epoch instant to ISO 8601, or null when absent. */
function msToIso(ms: number | null | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}
