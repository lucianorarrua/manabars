import type { ProviderUsage } from "../../contract.js";
import { deriveAnthropicPlan, loadFreshAnthropicCredentials } from "../../oauth/anthropic.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import { fetchAnthropicUsage } from "./client.js";
import { parseAnthropicUsage } from "./parser.js";

/**
 * Build the `anthropic` provider: read credentials, fetch usage, normalize into
 * items (every window, per-model), derive the plan name, and roll up the status.
 * No refresh, cache, or pace yet — those land in later tickets.
 */
export async function buildAnthropicProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const now = ctx.ports.clock.now();
  const credentials = await loadFreshAnthropicCredentials(ctx.ports, ctx.credentialPath, now);
  const raw = await fetchAnthropicUsage(ctx.ports.http, credentials.accessToken);
  const items = parseAnthropicUsage(raw, ctx.thresholds, now);

  return {
    provider: "anthropic",
    label: PROVIDER_LABELS.anthropic,
    plan: deriveAnthropicPlan(credentials.subscriptionType, credentials.rateLimitTier),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
