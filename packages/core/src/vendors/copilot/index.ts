import type { ProviderUsage } from "../../contract.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import { fetchCopilotUsage, readCopilotToken } from "./client.js";
import { deriveCopilotPlan, parseCopilotUsage } from "./parser.js";

/**
 * Build the `copilot` (GitHub Copilot) provider: read the OAuth token written by
 * the official device-flow sign-in, fetch the entitlement/quota endpoint, and
 * normalize the monthly premium-requests pool (plus any other quota buckets)
 * into amount items. The plan comes from `copilot_plan`. No token exchange,
 * refresh, or write-back — the stored token is reused as-is (ADR 0006).
 */
export async function buildCopilotProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const now = ctx.ports.clock.now();
  const token = await readCopilotToken(ctx.ports.fs, ctx.credentialPath);
  const raw = await fetchCopilotUsage(ctx.ports.http, token);
  const items = parseCopilotUsage(raw, ctx.thresholds, now);

  return {
    provider: "copilot",
    label: PROVIDER_LABELS.copilot,
    plan: deriveCopilotPlan(raw.copilot_plan ?? raw.access_type_sku ?? null),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
