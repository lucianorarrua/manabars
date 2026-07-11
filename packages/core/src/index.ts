import { CONTRACT_VERSION, type ProviderUsage, type UsageSnapshot } from "./contract.js";
import {
  DEFAULT_CREDENTIAL_PATHS,
  resolveThresholds,
  type ManabarsConfig,
  type Thresholds,
} from "./config.js";
import { cacheAgeSeconds, readCachedProvider, writeCachedProvider } from "./cache.js";
import type { Ports } from "./ports.js";
import { providerLabel } from "./vendors/labels.js";
import { PROVIDER_BUILDERS } from "./vendors/registry.js";
import type { ProviderBuilder } from "./vendors/types.js";

export type * from "./contract.js";
export type * from "./ports.js";
export type { ManabarsConfig, Thresholds } from "./config.js";
export { CONTRACT_VERSION } from "./contract.js";
export { statusForPct } from "./status.js";

/** Per-poll options. */
export interface GetSnapshotOptions {
  /** Providers to force-fresh; omitted → honor cache + interval. */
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
    async getSnapshot(options: GetSnapshotOptions = {}): Promise<UsageSnapshot> {
      const now = ports.clock.now();
      const forced = new Set(options.refresh ?? []);
      const providers: ProviderUsage[] = [];

      for (const name of config.providers) {
        const build = PROVIDER_BUILDERS[name];
        if (!build) {
          ports.logger.warn(`manabars: no adapter registered for provider "${name}"`);
          continue;
        }
        providers.push(
          await resolveProvider({
            ports,
            config,
            thresholds,
            name,
            build,
            forced: forced.has(name),
            now,
          }),
        );
      }

      return {
        version: CONTRACT_VERSION,
        generatedAt: now.toISOString(),
        providers,
      };
    },
  };
}

/**
 * Resolve one provider through the cache: serve the last-good snapshot within
 * the poll interval (unless forced), otherwise fetch fresh and persist it. On a
 * failed fetch, fall back to cached data marked stale, or — with no cache —
 * report an `error` provider. A provider never throws out of here (fail soft),
 * so one broken provider can't blank the whole snapshot. See ADR 0003.
 */
async function resolveProvider(args: {
  ports: Ports;
  config: ManabarsConfig;
  thresholds: Thresholds;
  name: string;
  build: ProviderBuilder;
  forced: boolean;
  now: Date;
}): Promise<ProviderUsage> {
  const { ports, config, thresholds, name, build, forced, now } = args;
  // Read the cache inside the try so even a failing cache port degrades softly.
  let cached: ProviderUsage | null = null;

  try {
    cached = await readCachedProvider(ports.cache, name);
    if (!forced && cached && cacheAgeSeconds(cached, now) < config.minIntervalSec) {
      return cached;
    }

    const apiKey = config.apiKeys?.[name];
    const credentialPath = resolveCredentialPath(name, config);
    const fresh = await build({ ports, credentialPath, apiKey, thresholds });
    await writeCachedProvider(ports.cache, fresh);
    return fresh;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ports.logger.warn(`manabars: provider "${name}" fetch failed: ${message}`);

    if (cached) {
      // Keep the cached items and their status/fetchedAt; just mark them stale.
      return { ...cached, stale: true, error: message };
    }
    return {
      provider: name,
      label: providerLabel(name),
      plan: null,
      items: [],
      status: "error",
      stale: false,
      fetchedAt: now.toISOString(),
      error: message,
    };
  }
}

function resolveCredentialPath(provider: string, config: ManabarsConfig): string {
  const override = config.credentialPaths?.[provider];
  if (override) return override;

  const fallback = DEFAULT_CREDENTIAL_PATHS[provider as keyof typeof DEFAULT_CREDENTIAL_PATHS];
  if (fallback) return fallback;

  // Key-based providers (e.g. OpenRouter) authenticate with `apiKeys`, not a
  // credential file, so they legitimately have no path. Only registered
  // providers reach here (unregistered ones are skipped upstream), so the
  // builder is the authority on what it needs — let it run and surface its own
  // error (e.g. "openrouter: no API key configured").
  return "";
}
