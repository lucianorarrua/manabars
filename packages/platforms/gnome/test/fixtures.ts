import type { ProviderStatus, ProviderUsage, Status, UsageItem, UsageSnapshot } from "@manabars/core";
import { statusForPct } from "@manabars/core";
import type { UiConfig } from "../src/presenter/index.js";

/** A stable "now" the reset/freshness assertions are pinned to. */
export const NOW = new Date("2026-07-09T14:00:00Z");

/** The thresholds the GNOME extension configures the core with (spec #8). */
const THRESHOLDS = { warnPct: 70, exhaustedPct: 90, paceTolerancePct: 5 };

/**
 * Status the core assigns at a given usedPct — the *real* `statusForPct`, so the
 * presenter's 70/90-cutoff colour test drives production threshold logic rather
 * than a fixture re-implementation.
 */
export function statusAt(usedPct: number): Status {
  return statusForPct(usedPct, THRESHOLDS);
}

export function percentItem(overrides: Partial<UsageItem> & { id: string }): UsageItem {
  const usedPct = overrides.usedPct ?? 0;
  return {
    kind: "session",
    label: "Session",
    model: null,
    scope: null,
    display: "percent",
    usedPct,
    resetsAt: null,
    windowSeconds: null,
    status: overrides.status ?? statusAt(usedPct ?? 0),
    pace: null,
    ...overrides,
  };
}

export function amountItem(overrides: Partial<UsageItem> & { id: string }): UsageItem {
  return {
    kind: "credits",
    label: "Credits",
    model: null,
    scope: null,
    display: "amount",
    usedPct: null,
    used: null,
    limit: null,
    unit: "USD",
    resetsAt: null,
    windowSeconds: null,
    status: "ok",
    pace: null,
    ...overrides,
  };
}

export function provider(overrides: Partial<ProviderUsage> & { provider: string }): ProviderUsage {
  const items = overrides.items ?? [];
  return {
    label: overrides.provider === "anthropic" ? "Claude" : "Codex",
    plan: null,
    status: rollup(items),
    stale: false,
    fetchedAt: NOW.toISOString(),
    error: null,
    items,
    ...overrides,
  };
}

/** Worst item status, mirroring the core's provider roll-up. */
function rollup(items: UsageItem[]): ProviderStatus {
  let worst: Status = "ok";
  for (const i of items) {
    if (i.status === "exhausted") return "exhausted";
    if (i.status === "warn") worst = "warn";
  }
  return worst;
}

export function snapshot(providers: ProviderUsage[]): UsageSnapshot {
  return { version: 1, generatedAt: NOW.toISOString(), providers };
}

export function uiConfig(overrides: Partial<UiConfig> = {}): UiConfig {
  return {
    principalProvider: "anthropic",
    panelMode: "icon-percent",
    orbWindow: "session",
    now: NOW,
    timeZone: "UTC",
    locale: "es",
    ...overrides,
  };
}
