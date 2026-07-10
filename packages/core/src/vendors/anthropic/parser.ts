import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { statusForPct } from "../../status.js";
import type { AnthropicUsageResponse, AnthropicWindow } from "./client.js";

/**
 * Which percentage windows map to a mana bar and how. A per-model quota
 * (`seven_day_sonnet`) flows through as its own weekly item — same granularity
 * segmented by model — rather than forcing a schema change (ADR 0001). Adding a
 * window is one row here. (`extra_usage` is credits, an amount window, handled
 * separately.)
 */
interface WindowSpec {
  /** Key in the usage response. */
  key: keyof AnthropicUsageResponse;
  id: string;
  kind: string;
  label: string;
  model: string | null;
}

const WINDOW_SPECS: WindowSpec[] = [
  { key: "five_hour", id: "anthropic:session", kind: "session", label: "Session", model: null },
  { key: "seven_day", id: "anthropic:weekly", kind: "weekly", label: "Weekly", model: null },
  {
    key: "seven_day_sonnet",
    id: "anthropic:weekly:sonnet",
    kind: "weekly",
    label: "Weekly · Sonnet",
    model: "claude-sonnet-4-5",
  },
];

/**
 * Normalize the raw Anthropic usage response into the contract's item list —
 * every percentage window, per-model items flowing through as separate items.
 */
export function parseAnthropicUsage(
  raw: AnthropicUsageResponse,
  thresholds: Thresholds,
): UsageItem[] {
  const items: UsageItem[] = [];
  for (const spec of WINDOW_SPECS) {
    const item = toPercentItem(spec, raw[spec.key], thresholds);
    if (item) items.push(item);
  }
  return items;
}

function toPercentItem(
  spec: WindowSpec,
  window: AnthropicWindow | undefined,
  thresholds: Thresholds,
): UsageItem | null {
  if (!window || typeof window.utilization !== "number") return null;

  return {
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    model: spec.model,
    scope: null,
    display: "percent",
    usedPct: window.utilization,
    resetsAt: window.resets_at ?? null,
    status: statusForPct(window.utilization, thresholds),
  };
}
