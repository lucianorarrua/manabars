import type { Pace } from "./contract.js";

// Canonical window durations, in seconds. The Anthropic API omits window length,
// so its parser maps each window's kind to one of these (session → 5h, weekly →
// 7d); Codex ships its own duration and does not use them.
export const SESSION_WINDOW_SECONDS = 5 * 60 * 60; // five_hour
export const WEEKLY_WINDOW_SECONDS = 7 * 24 * 60 * 60; // seven_day
export const DAILY_WINDOW_SECONDS = 24 * 60 * 60; // Gemini daily request quota

/**
 * Compute the stateless pace hint: usage percent vs. the elapsed fraction of the
 * window. `ahead` means burning quota faster than the clock (used more than time
 * elapsed), `behind` means slower; `deltaPct` is the signed gap in percentage
 * points. Returns `null` when the window can't be placed on a clock (no reset
 * instant or no positive duration). No history is stored — this is a pure
 * function of the current instant.
 */
export function computePace(args: {
  usedPct: number;
  resetsAt: string | null;
  windowSeconds: number | null;
  now: Date;
  tolerancePct: number;
}): Pace | null {
  const { usedPct, resetsAt, windowSeconds, now, tolerancePct } = args;
  if (resetsAt == null || windowSeconds == null || windowSeconds <= 0) return null;

  const resetMs = Date.parse(resetsAt);
  if (Number.isNaN(resetMs)) return null;

  const remainingSeconds = (resetMs - now.getTime()) / 1000;
  const elapsedFraction = (windowSeconds - remainingSeconds) / windowSeconds;
  const elapsedPct = Math.min(100, Math.max(0, elapsedFraction * 100));

  const deltaPct = Math.round(usedPct - elapsedPct);
  const state =
    deltaPct > tolerancePct ? "ahead" : deltaPct < -tolerancePct ? "behind" : "on-track";

  return { state, deltaPct };
}
