import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { percentItem } from "../../item.js";
import { SESSION_WINDOW_SECONDS, WEEKLY_WINDOW_SECONDS } from "../../pace.js";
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
  /** Window length in seconds — the Claude API omits it, so we infer per window. */
  windowSeconds: number;
}

const WINDOW_SPECS: WindowSpec[] = [
  { key: "five_hour", id: "anthropic:session", kind: "session", label: "Session", model: null, windowSeconds: SESSION_WINDOW_SECONDS },
  { key: "seven_day", id: "anthropic:weekly", kind: "weekly", label: "Weekly", model: null, windowSeconds: WEEKLY_WINDOW_SECONDS },
  {
    key: "seven_day_sonnet",
    id: "anthropic:weekly:sonnet",
    kind: "weekly",
    label: "Weekly · Sonnet",
    model: "claude-sonnet-4-5",
    windowSeconds: WEEKLY_WINDOW_SECONDS,
  },
];

/**
 * Normalize the raw Anthropic usage response into the contract's item list —
 * every percentage window, per-model items flowing through as separate items,
 * each with pace computed against `now` (window durations inferred by kind).
 */
export function parseAnthropicUsage(
  raw: AnthropicUsageResponse,
  thresholds: Thresholds,
  now: Date,
): UsageItem[] {
  const items: UsageItem[] = [];
  for (const spec of WINDOW_SPECS) {
    const item = toPercentItem(spec, raw[spec.key], thresholds, now);
    if (item) items.push(item);
  }
  return items;
}

function toPercentItem(
  spec: WindowSpec,
  window: AnthropicWindow | undefined,
  thresholds: Thresholds,
  now: Date,
): UsageItem | null {
  if (!window || typeof window.utilization !== "number") return null;

  return percentItem({
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    model: spec.model,
    usedPct: window.utilization,
    resetsAt: window.resets_at ?? null,
    thresholds,
    windowSeconds: spec.windowSeconds,
    now,
  });
}
