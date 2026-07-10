import type { UsageItem } from "../../contract.js";
import type { Thresholds } from "../../config.js";
import { percentItem } from "../../item.js";
import type { OpenAICredits, OpenAIUsageResponse, OpenAIWindow } from "./client.js";

/** How each rate-limit window maps to a mana bar, and where to read it. */
interface WindowSpec {
  id: string;
  kind: string;
  label: string;
  scope: string | null;
  select: (raw: OpenAIUsageResponse) => OpenAIWindow | undefined;
}

const WINDOW_SPECS: WindowSpec[] = [
  { id: "openai:session", kind: "session", label: "Session", scope: null, select: (r) => r.rate_limit?.primary_window },
  { id: "openai:weekly", kind: "weekly", label: "Weekly", scope: null, select: (r) => r.rate_limit?.secondary_window },
  { id: "openai:code-review", kind: "weekly", label: "Code review", scope: "code-review", select: (r) => r.code_review_rate_limit?.primary_window },
];

/**
 * Normalize the raw Codex usage response into the contract's item list: the
 * session and weekly windows, the code-review-scoped weekly, and the credit
 * balance as an amount item.
 */
export function parseOpenAIUsage(
  raw: OpenAIUsageResponse,
  thresholds: Thresholds,
  now: Date,
): UsageItem[] {
  const items: UsageItem[] = [];

  for (const spec of WINDOW_SPECS) {
    const item = toWindowItem(spec, spec.select(raw), thresholds, now);
    if (item) items.push(item);
  }

  const credits = toCreditsItem(raw.credits);
  if (credits) items.push(credits);

  return items;
}

function toWindowItem(
  spec: WindowSpec,
  window: OpenAIWindow | undefined,
  thresholds: Thresholds,
  now: Date,
): UsageItem | null {
  if (!window || typeof window.used_percent !== "number") return null;
  return percentItem({
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    scope: spec.scope,
    usedPct: window.used_percent,
    resetsAt: unixSecondsToIso(window.reset_at),
    thresholds,
    // Codex ships the window duration explicitly — no inference needed.
    windowSeconds: typeof window.limit_window_seconds === "number" ? window.limit_window_seconds : null,
    now,
  });
}

/**
 * The credit balance is a spendable amount, not a used/cap split, so there is no
 * meaningful percentage. We carry the balance as the available `limit` (the
 * amount readout) with `used` and `usedPct` null — never a false full bar (spec:
 * no false percentage). Codex exposes no currency field; USD is assumed. An
 * `unlimited` plan has no balance to show.
 */
function toCreditsItem(credits: OpenAICredits | undefined): UsageItem | null {
  if (!credits) return null;
  const unlimited = credits.unlimited === true;

  return {
    id: "openai:credits",
    kind: "credits",
    label: "Credits",
    model: null,
    scope: null,
    display: "amount",
    usedPct: null,
    used: null,
    limit: unlimited ? null : parseMoney(credits.balance),
    unit: "USD",
    resetsAt: null,
    // Credits are a spendable balance, not a resetting window — no duration.
    windowSeconds: null,
    status: "ok",
  };
}

/** Parse a money value that may arrive as a number or a "$12.34" string. */
function parseMoney(value: number | string | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value.replace(/[^0-9.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Convert a unix-seconds instant to ISO 8601, or null when absent. */
function unixSecondsToIso(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  return new Date(seconds * 1000).toISOString();
}
