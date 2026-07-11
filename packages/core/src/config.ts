/**
 * Static configuration passed once to `createManabars`. Per-poll options live on
 * `getSnapshot`. See ADR 0005.
 */

export interface Thresholds {
  /** usedPct at/above which an item is `warn`. */
  warnPct: number;
  /** usedPct at/above which an item is `exhausted`. */
  exhaustedPct: number;
  /** Pace tolerance band, in percentage points, around "on-track". */
  paceTolerancePct: number;
}

export interface ManabarsConfig {
  providers: string[];
  /**
   * Per-provider credential file path overrides, keyed by provider name — an
   * open map like `providers`, so any provider can be configured. `anthropic`
   * and `openai` fall back to {@link DEFAULT_CREDENTIAL_PATHS} when omitted.
   */
  credentialPaths?: Record<string, string>;
  /**
   * Per-provider API keys, keyed by provider name, for key-based providers
   * (e.g. OpenRouter, z.ai). Reaches each adapter via its build context; absent
   * for the OAuth-file providers (`anthropic`, `openai`).
   */
  apiKeys?: Record<string, string>;
  minIntervalSec: number;
  thresholds?: Partial<Thresholds>;
}

/** Sensible defaults (ADR 0005): warn 80%, exhausted 100%, pace tolerance ±5%. */
export const DEFAULT_THRESHOLDS: Thresholds = {
  warnPct: 80,
  exhaustedPct: 100,
  paceTolerancePct: 5,
};

export const DEFAULT_CREDENTIAL_PATHS = {
  anthropic: "~/.claude/.credentials.json",
  openai: "~/.codex/auth.json",
  google: "~/.gemini/oauth_creds.json",
  copilot: "~/.config/github-copilot/apps.json",
} as const;

/** Resolve partial thresholds against the defaults. */
export function resolveThresholds(partial?: Partial<Thresholds>): Thresholds {
  return { ...DEFAULT_THRESHOLDS, ...partial };
}
