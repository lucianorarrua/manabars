import type { ProviderUsage } from "../../contract.js";
import { deriveOpenAIPlan, readOpenAICredentials } from "../../oauth/openai.js";
import { rollUpStatus } from "../../status.js";
import type { ProviderContext } from "../types.js";
import { fetchOpenAIUsage } from "./client.js";
import { parseOpenAIUsage } from "./parser.js";

/**
 * Build the `openai` (Codex) provider: read credentials, fetch usage, normalize
 * windows + credits into items, derive the plan from `plan_type`, and roll up
 * the status (reusing the shared roll-up). No refresh, cache, or pace yet.
 */
export async function buildOpenAIProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const credentials = await readOpenAICredentials(ctx.ports.fs, ctx.credentialPath);
  const raw = await fetchOpenAIUsage(ctx.ports.http, credentials.accessToken, credentials.accountId);
  const now = ctx.ports.clock.now();
  const items = parseOpenAIUsage(raw, ctx.thresholds, now);

  return {
    provider: "openai",
    label: "Codex",
    plan: deriveOpenAIPlan(raw.plan_type ?? null),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
