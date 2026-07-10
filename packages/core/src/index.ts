import { CONTRACT_VERSION, type ProviderUsage, type UsageSnapshot } from "./contract.js";
import {
  DEFAULT_CREDENTIAL_PATHS,
  resolveThresholds,
  type ManabarsConfig,
} from "./config.js";
import type { Ports } from "./ports.js";
import { PROVIDER_BUILDERS } from "./vendors/registry.js";

export type * from "./contract.js";
export type * from "./ports.js";
export type { ManabarsConfig, Thresholds } from "./config.js";
export { CONTRACT_VERSION } from "./contract.js";

/** Per-poll options. */
export interface GetSnapshotOptions {
  /** Providers to force-fresh; omitted → honor cache + interval (later ticket). */
  refresh?: string[];
}

export interface Manabars {
  getSnapshot(options?: GetSnapshotOptions): Promise<UsageSnapshot>;
}

/**
 * Build the core with injected ports and static config. The core never
 * constructs its ports — this is what keeps it testable and portable to GJS and
 * the sidecar runtime. See ADR 0005.
 */
export function createManabars(args: { ports: Ports; config: ManabarsConfig }): Manabars {
  const { ports, config } = args;
  const thresholds = resolveThresholds(config.thresholds);

  return {
    async getSnapshot(_options: GetSnapshotOptions = {}): Promise<UsageSnapshot> {
      const providers: ProviderUsage[] = [];

      for (const name of config.providers) {
        const build = PROVIDER_BUILDERS[name];
        if (!build) {
          ports.logger.warn(`manabars: no adapter registered for provider "${name}"`);
          continue;
        }
        const credentialPath = resolveCredentialPath(name, config);
        providers.push(await build({ ports, credentialPath, thresholds }));
      }

      return {
        version: CONTRACT_VERSION,
        generatedAt: ports.clock.now().toISOString(),
        providers,
      };
    },
  };
}

function resolveCredentialPath(provider: string, config: ManabarsConfig): string {
  const override = config.credentialPaths?.[provider as "anthropic" | "openai"];
  if (override) return override;

  const fallback = DEFAULT_CREDENTIAL_PATHS[provider as keyof typeof DEFAULT_CREDENTIAL_PATHS];
  if (fallback) return fallback;

  throw new Error(`manabars: no credential path configured for provider "${provider}"`);
}
