/**
 * The `UsageSnapshot` contract — the single normalized data structure the core
 * produces and every platform UI renders. See ADR 0001 and `CONTEXT.md` for the
 * field-by-field glossary. This is the root dependency of the whole project;
 * keep it in lockstep with those documents.
 */

/** Current contract version. Guards the JSON/sidecar boundary against drift. */
export const CONTRACT_VERSION = 1;

/** Health of a single item or the roll-up of a provider. */
export type Status = "ok" | "warn" | "exhausted";

/** Provider roll-up adds `error` (the fetch itself failed with no cached data). */
export type ProviderStatus = Status | "error";

/**
 * Stateless pace hint: how usage compares to the elapsed fraction of the window.
 * Computed by the core so all platforms agree.
 */
export type Pace = {
  state: "ahead" | "on-track" | "behind";
  deltaPct: number;
};

/** One measured quota = one mana bar. The unit of the contract. */
export type UsageItem = {
  /** Stable list key, e.g. "anthropic:weekly:sonnet". */
  id: string;
  /** Open discriminator: "session" | "weekly" | "credits" | ... */
  kind: string;
  label: string;
  /** The specific model a quota applies to; `null` = aggregate across models. */
  model?: string | null;
  /** An activity segment (e.g. "code-review"); `null` = general. */
  scope?: string | null;
  /** Which readout the UI shows. */
  display: "percent" | "amount";
  /** 0–100, always drives the bar fill; `null` only for uncapped items. */
  usedPct: number | null;
  /** Absolute quantities for `display: "amount"`. */
  used?: number | null;
  limit?: number | null;
  unit?: string | null;
  /** ISO 8601 instant the window resets; the UI formats it. */
  resetsAt: string | null;
  /**
   * Length of the resetting window in seconds — the same duration the core uses
   * to compute pace, surfaced so any UI can render a "ventana 5h/7d" hint.
   * `null`/absent for items with no window (e.g. credits).
   */
  windowSeconds?: number | null;
  status: Status;
  /** Computed by the core; `null`/absent when not applicable. */
  pace?: Pace | null;
};

/** One provider's normalized state. */
export type ProviderUsage = {
  provider: string;
  label: string;
  plan: string | null;
  items: UsageItem[];
  /** Roll-up: the worst of its items' statuses, or `error` when the fetch failed. */
  status: ProviderStatus;
  /** Are the items cached fallback (the latest fetch failed)? */
  stale: boolean;
  /** ISO 8601; when the items were actually fetched. */
  fetchedAt: string;
  error?: string | null;
};

/** Top-level payload. */
export type UsageSnapshot = {
  version: number;
  generatedAt: string;
  providers: ProviderUsage[];
};
