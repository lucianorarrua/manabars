import type { ProviderUsage } from "./contract.js";
import type { CacheStore } from "./ports.js";

/** Cache key for a provider's last-good snapshot. */
export function cacheKey(provider: string): string {
  return `manabars:provider:${provider}`;
}

/** Read a provider's last-good `ProviderUsage`, or null when absent/corrupt. */
export async function readCachedProvider(
  cache: CacheStore,
  provider: string,
): Promise<ProviderUsage | null> {
  const raw = await cache.get(cacheKey(provider));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ProviderUsage;
  } catch {
    return null;
  }
}

/** Persist a provider's `ProviderUsage` as its new last-good snapshot. */
export async function writeCachedProvider(
  cache: CacheStore,
  provider: ProviderUsage,
): Promise<void> {
  await cache.set(cacheKey(provider.provider), JSON.stringify(provider));
}

/**
 * Age of a cached provider in seconds relative to `now`, from its `fetchedAt`.
 * A missing/unparseable timestamp reads as infinitely old, forcing a refresh.
 */
export function cacheAgeSeconds(provider: ProviderUsage, now: Date): number {
  const fetchedMs = Date.parse(provider.fetchedAt);
  if (Number.isNaN(fetchedMs)) return Number.POSITIVE_INFINITY;
  return (now.getTime() - fetchedMs) / 1000;
}
