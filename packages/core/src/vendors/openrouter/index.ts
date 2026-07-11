import type { ProviderUsage } from "../../contract.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import { fetchOpenRouterKey } from "./client.js";
import { parseOpenRouterCredits } from "./parser.js";

/**
 * Build the `openrouter` provider: authenticate with the configured API key,
 * fetch the key's credit state, and normalize it into a single USD amount item.
 * OpenRouter has no plan concept — `plan` stays null. No refresh, no write-back.
 */
export async function buildOpenRouterProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  if (!ctx.apiKey) {
    throw new Error("openrouter: no API key configured");
  }

  const now = ctx.ports.clock.now();
  const raw = await fetchOpenRouterKey(ctx.ports.http, ctx.apiKey);
  const items = parseOpenRouterCredits(raw, ctx.thresholds);

  return {
    provider: "openrouter",
    label: PROVIDER_LABELS.openrouter,
    plan: null,
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
