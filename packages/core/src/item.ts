import type { UsageItem } from "./contract.js";
import type { Thresholds } from "./config.js";
import { statusForPct } from "./status.js";

/**
 * Build a percentage-based mana bar with its status derived from the configured
 * thresholds. Shared by every provider parser so item construction and status
 * mapping live in one place.
 */
export function percentItem(args: {
  id: string;
  kind: string;
  label: string;
  model?: string | null;
  scope?: string | null;
  usedPct: number;
  resetsAt: string | null;
  thresholds: Thresholds;
}): UsageItem {
  return {
    id: args.id,
    kind: args.kind,
    label: args.label,
    model: args.model ?? null,
    scope: args.scope ?? null,
    display: "percent",
    usedPct: args.usedPct,
    resetsAt: args.resetsAt,
    status: statusForPct(args.usedPct, args.thresholds),
  };
}
