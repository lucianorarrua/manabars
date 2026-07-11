import type { ProviderUsage } from "../../contract.js";
import { deriveGooglePlan, loadFreshGoogleCredentials } from "../../oauth/google.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import { fetchGoogleUsage } from "./client.js";
import { parseGoogleUsage } from "./parser.js";

/**
 * Build the `google` (Gemini) provider: read credentials (refreshing + writing
 * back an expired token), fetch the Code Assist daily quotas, normalize them
 * into windowed percent items (aggregate + per-model), derive the plan tier, and
 * roll up the status. The OAuth read/refresh/write-back is shared with the other
 * OAuth-file providers.
 */
export async function buildGoogleProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const now = ctx.ports.clock.now();
  const credentials = await loadFreshGoogleCredentials(ctx.ports, ctx.credentialPath, now);
  const raw = await fetchGoogleUsage(ctx.ports.http, credentials.accessToken);
  const items = parseGoogleUsage(raw, ctx.thresholds, now);

  return {
    provider: "google",
    label: PROVIDER_LABELS.google,
    plan: deriveGooglePlan(raw.currentTier?.name ?? raw.currentTier?.id ?? null),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
