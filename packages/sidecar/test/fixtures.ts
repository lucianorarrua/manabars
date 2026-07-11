import type { Ports, ProviderUsage } from "@manabars/core";

/** How the core keys a provider's last-good cache entry (see core/cache.ts). */
const cacheKey = (provider: string): string => `manabars:provider:${provider}`;

/** A fixed instant so `now`-relative presenter output is deterministic. */
export const NOW = new Date("2026-07-11T12:00:00.000Z");

/** A realistic cached provider: fetched 60s ago (< the 300s default interval),
 * so the core serves it straight from cache with no HTTP. */
export function cachedAnthropic(): ProviderUsage {
  return {
    provider: "anthropic",
    label: "Claude",
    plan: "Pro",
    status: "ok",
    stale: false,
    fetchedAt: "2026-07-11T11:59:00.000Z",
    items: [
      {
        id: "anthropic:session",
        kind: "session",
        label: "Sesión",
        display: "percent",
        usedPct: 42,
        resetsAt: "2026-07-11T15:00:00.000Z",
        windowSeconds: 18000,
        status: "ok",
      },
      {
        id: "anthropic:weekly",
        kind: "weekly",
        label: "Semanal",
        display: "percent",
        usedPct: 61,
        resetsAt: "2026-07-14T00:00:00.000Z",
        windowSeconds: 604800,
        status: "ok",
      },
    ],
  };
}

export interface MockPorts extends Ports {
  /** URLs the HTTP port was asked for (proves cache-hit paths need no network). */
  httpCalls: string[];
  logs: { level: string; message: string }[];
  cacheData: Map<string, string>;
}

export interface MockPortOptions {
  now?: Date;
  /** Seed the disk cache with these providers (keyed the way the core keys them). */
  cachedProviders?: ProviderUsage[];
  /** Value the `fs.readFile` mock rejects with (default: a not-found error). */
  fsError?: Error;
}

/** A fully mocked port set — no real fs/network/clock. */
export function makePorts(options: MockPortOptions = {}): MockPorts {
  const now = options.now ?? NOW;
  const httpCalls: string[] = [];
  const logs: { level: string; message: string }[] = [];
  const cacheData = new Map<string, string>();
  const settingsData = new Map<string, string>();

  for (const provider of options.cachedProviders ?? []) {
    cacheData.set(cacheKey(provider.provider), JSON.stringify(provider));
  }

  const fsError = options.fsError ?? new Error("ENOENT: no such file");

  return {
    httpCalls,
    logs,
    cacheData,
    fs: {
      readFile: () => Promise.reject(fsError),
      writeFile: () => Promise.resolve(),
      rename: () => Promise.resolve(),
    },
    http: {
      get: (req) => {
        httpCalls.push(req.url);
        return Promise.reject(new Error("network disabled in tests"));
      },
      post: (req) => {
        httpCalls.push(req.url);
        return Promise.reject(new Error("network disabled in tests"));
      },
    },
    clock: { now: () => now },
    cache: {
      get: (key) => Promise.resolve(cacheData.get(key) ?? null),
      set: (key, value) => {
        cacheData.set(key, value);
        return Promise.resolve();
      },
    },
    settings: {
      get: (key) => Promise.resolve(settingsData.get(key) ?? null),
      set: (key, value) => {
        settingsData.set(key, value);
        return Promise.resolve();
      },
    },
    logger: {
      debug: (message) => logs.push({ level: "debug", message }),
      info: (message) => logs.push({ level: "info", message }),
      warn: (message) => logs.push({ level: "warn", message }),
      error: (message) => logs.push({ level: "error", message }),
    },
  };
}
