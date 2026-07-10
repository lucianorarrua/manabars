import type { ProviderUsage } from "../../contract.js";
import { readAnthropicCredentials } from "../../oauth/anthropic.js";
import { rollUpStatus } from "../../status.js";
import type { ProviderContext } from "../types.js";
import { fetchAnthropicUsage } from "./client.js";
import { parseAnthropicUsage } from "./parser.js";

/**
 * Build the `anthropic` provider: read credentials, fetch usage, normalize into
 * items, and roll up the status. No refresh, cache, or pace yet (walking
 * skeleton) — `plan` is derived in a later ticket.
 */
export async function buildAnthropicProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const credentials = await readAnthropicCredentials(ctx.ports.fs, ctx.credentialPath);
  const raw = await fetchAnthropicUsage(ctx.ports.http, credentials.accessToken);
  const items = parseAnthropicUsage(raw, ctx.thresholds);

  return {
    provider: "anthropic",
    label: "Claude",
    plan: null,
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: ctx.ports.clock.now().toISOString(),
    error: null,
  };
}
