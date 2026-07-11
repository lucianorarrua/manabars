import type { ProviderUsage } from "../../contract.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import type { ZaiUsageResponse } from "./client.js";
import { fetchZaiUsage } from "./client.js";
import { parseZaiUsage } from "./parser.js";

/**
 * Build the `zai` provider: authenticate with the configured API key, fetch the
 * GLM Coding Plan quota windows, and normalize them into windowed percent items.
 * The plan tier (Lite / Pro / Max) is carried as `plan`. No refresh, no
 * write-back — the key is a static credential.
 */
export async function buildZaiProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  if (!ctx.apiKey) {
    throw new Error("zai: no API key configured");
  }

  const now = ctx.ports.clock.now();
  const raw = await fetchZaiUsage(ctx.ports.http, ctx.apiKey);
  const items = parseZaiUsage(raw, ctx.thresholds, now);

  return {
    provider: "zai",
    label: PROVIDER_LABELS.zai,
    plan: deriveZaiPlan(raw),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}

/**
 * Derive the display plan name from the response's `data.level` tier
 * ("lite"/"pro"/"max" → "Lite"/"Pro"/"Max"). Returns null when absent so the UI
 * shows no plan rather than an invented one.
 */
function deriveZaiPlan(raw: ZaiUsageResponse): string | null {
  const level = raw.data?.level;
  if (typeof level !== "string" || level.trim() === "") return null;
  const normalized = level.trim().toLowerCase();
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}
