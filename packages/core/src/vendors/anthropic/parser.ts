import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { statusForPct } from "../../status.js";
import type { AnthropicUsageResponse, AnthropicWindow } from "./client.js";

/**
 * Normalize the raw Anthropic usage response into the contract's item list.
 * The skeleton maps only `five_hour` → the session bar; the remaining windows
 * (weekly, per-model, credits) land in a later ticket.
 */
export function parseAnthropicUsage(
  raw: AnthropicUsageResponse,
  thresholds: Thresholds,
): UsageItem[] {
  const items: UsageItem[] = [];

  const session = toPercentItem({
    id: "anthropic:session",
    kind: "session",
    label: "Session",
    window: raw.five_hour,
    thresholds,
  });
  if (session) items.push(session);

  return items;
}

function toPercentItem(args: {
  id: string;
  kind: string;
  label: string;
  window: AnthropicWindow | undefined;
  thresholds: Thresholds;
}): UsageItem | null {
  const { id, kind, label, window, thresholds } = args;
  if (!window || typeof window.utilization !== "number") return null;

  return {
    id,
    kind,
    label,
    model: null,
    scope: null,
    display: "percent",
    usedPct: window.utilization,
    resetsAt: window.resets_at ?? null,
    status: statusForPct(window.utilization, thresholds),
  };
}
