import type { ProviderUsage } from "../contract.js";
import type { Thresholds } from "../config.js";
import type { Ports } from "../ports.js";

/** Everything a provider adapter needs to build its `ProviderUsage`. */
export interface ProviderContext {
  ports: Ports;
  /** Resolved credential file path for this provider. */
  credentialPath: string;
  thresholds: Thresholds;
}

/** A provider adapter: turns ports + config into one provider's usage. */
export type ProviderBuilder = (ctx: ProviderContext) => Promise<ProviderUsage>;
