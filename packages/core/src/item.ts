import type { UsageItem } from "./contract.js";
import type { Thresholds } from "./config.js";
import { computePace } from "./pace.js";
import { statusForPct } from "./status.js";

/**
 * Build a percentage-based mana bar with its status derived from the configured
 * thresholds, and — when a window duration and clock are supplied — its pace.
 * Shared by every provider parser so item construction, status, and pace live in
 * one place.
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
  /** Window length in seconds; enables pace when combined with `now`. */
  windowSeconds?: number | null;
  now?: Date;
}): UsageItem {
  const pace =
    args.windowSeconds != null && args.now
      ? computePace({
          usedPct: args.usedPct,
          resetsAt: args.resetsAt,
          windowSeconds: args.windowSeconds,
          now: args.now,
          tolerancePct: args.thresholds.paceTolerancePct,
        })
      : null;

  return {
    id: args.id,
    kind: args.kind,
    label: args.label,
    model: args.model ?? null,
    scope: args.scope ?? null,
    display: "percent",
    usedPct: args.usedPct,
    resetsAt: args.resetsAt,
    windowSeconds: args.windowSeconds ?? null,
    status: statusForPct(args.usedPct, args.thresholds),
    pace,
  };
}
