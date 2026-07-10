import type { ProviderUsage } from "../../contract.js";
import { deriveAnthropicPlan, readAnthropicCredentials } from "../../oauth/anthropic.js";
import { rollUpStatus } from "../../status.js";
import type { ProviderContext } from "../types.js";
import { fetchAnthropicUsage } from "./client.js";
import { parseAnthropicUsage } from "./parser.js";

/**
 * Build the `anthropic` provider: read credentials, fetch usage, normalize into
 * items (every window, per-model), derive the plan name, and roll up the status.
 * No refresh, cache, or pace yet — those land in later tickets.
 */
export async function buildAnthropicProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const credentials = await readAnthropicCredentials(ctx.ports.fs, ctx.credentialPath);
  const raw = await fetchAnthropicUsage(ctx.ports.http, credentials.accessToken);
  const items = parseAnthropicUsage(raw, ctx.thresholds);

  return {
    provider: "anthropic",
    label: "Claude",
    plan: deriveAnthropicPlan(credentials.subscriptionType, credentials.rateLimitTier),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: ctx.ports.clock.now().toISOString(),
    error: null,
  };
}
