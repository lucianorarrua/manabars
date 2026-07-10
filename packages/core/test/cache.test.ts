import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { cacheKey } from "../src/cache.js";
import type { ProviderUsage } from "../src/contract.js";
import type { Ports } from "../src/ports.js";
import {
  ANTHROPIC_CREDENTIALS,
  ANTHROPIC_USAGE,
  FIXED_NOW,
  OPENAI_CREDENTIALS,
  OPENAI_USAGE,
} from "./fixtures.js";

/** A last-good cached provider with a distinctive item so we can tell it apart. */
function cachedProvider(provider: string, ageSeconds: number): ProviderUsage {
  return {
    provider,
    label: provider === "anthropic" ? "Claude" : "Codex",
    plan: "Cached Plan",
    items: [
      {
        id: `${provider}:session`,
        kind: "session",
        label: "Session",
        model: null,
        scope: null,
        display: "percent",
        usedPct: 99,
        resetsAt: null,
        status: "warn",
      },
    ],
    status: "warn",
    stale: false,
    fetchedAt: new Date(FIXED_NOW.getTime() - ageSeconds * 1000).toISOString(),
    error: null,
  };
}

interface Harness {
  ports: Ports;
  cache: Map<string, string>;
  cacheWrites: string[];
  httpGets: string[];
}

function harness(opts: { seed?: ProviderUsage[]; failHosts?: string[] } = {}): Harness {
  const cache = new Map<string, string>();
  for (const p of opts.seed ?? []) cache.set(cacheKey(p.provider), JSON.stringify(p));
  const failHosts = opts.failHosts ?? [];
  const cacheWrites: string[] = [];
  const httpGets: string[] = [];

  const ports: Ports = {
    fs: {
      readFile: async (path) => {
        if (path.includes(".claude")) return ANTHROPIC_CREDENTIALS;
        if (path.includes(".codex")) return OPENAI_CREDENTIALS;
        throw new Error(`no such file: ${path}`);
      },
      writeFile: async () => {},
      rename: async () => {},
    },
    http: {
      get: async (request) => {
        httpGets.push(request.url);
        if (failHosts.some((h) => request.url.includes(h))) return { status: 500, body: "" };
        if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
        if (request.url.includes("chatgpt.com")) return { status: 200, body: OPENAI_USAGE };
        throw new Error(`unexpected get: ${request.url}`);
      },
      post: async () => {
        throw new Error("no refresh expected");
      },
    },
    clock: { now: () => FIXED_NOW },
    cache: {
      get: async (key) => cache.get(key) ?? null,
      set: async (key, value) => {
        cacheWrites.push(key);
        cache.set(key, value);
      },
    },
    settings: { get: async () => null, set: async () => {} },
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  };

  return { ports, cache, cacheWrites, httpGets };
}

const anthropicConfig = { providers: ["anthropic"], minIntervalSec: 300 };

describe("cache, staleness & poll interval (#7)", () => {
  it("writes the last-good snapshot per provider on a successful fetch", async () => {
    const h = harness();
    await createManabars({ ports: h.ports, config: anthropicConfig }).getSnapshot();

    expect(h.cacheWrites).toContain(cacheKey("anthropic"));
    const stored = JSON.parse(h.cache.get(cacheKey("anthropic"))!) as ProviderUsage;
    expect(stored.provider).toBe("anthropic");
    expect(stored.items.length).toBeGreaterThan(0);
  });

  it("serves stale cached data when a fetch fails but a cache exists", async () => {
    const cached = cachedProvider("anthropic", 3600); // older than the interval → refetch
    const h = harness({ seed: [cached], failHosts: ["anthropic.com"] });
    const snapshot = await createManabars({ ports: h.ports, config: anthropicConfig }).getSnapshot();
    const provider = snapshot.providers[0]!;

    expect(provider.stale).toBe(true);
    expect(provider.error).toBeTruthy();
    expect(provider.items).toEqual(cached.items); // items from cache
    expect(provider.fetchedAt).toBe(cached.fetchedAt); // fetchedAt from cache
    expect(provider.status).toBe("warn"); // status from cached data, not "error"
  });

  it("reports an error provider (empty items) when a fetch fails with no cache, without affecting others", async () => {
    const h = harness({ failHosts: ["anthropic.com"] });
    const snapshot = await createManabars({
      ports: h.ports,
      config: { providers: ["anthropic", "openai"], minIntervalSec: 300 },
    }).getSnapshot();

    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;
    expect(anthropic.status).toBe("error");
    expect(anthropic.items).toEqual([]);
    expect(anthropic.error).toBeTruthy();

    // Fail soft: the other provider is unaffected.
    const openai = snapshot.providers.find((p) => p.provider === "openai")!;
    expect(openai.status).not.toBe("error");
    expect(openai.items.length).toBeGreaterThan(0);
  });

  it("serves from cache with no HTTP call within the poll interval", async () => {
    const cached = cachedProvider("anthropic", 60); // within 300s
    const h = harness({ seed: [cached] });
    const snapshot = await createManabars({ ports: h.ports, config: anthropicConfig }).getSnapshot();

    expect(h.httpGets).toEqual([]); // no fetch at all
    expect(snapshot.providers[0]!.items[0]!.usedPct).toBe(99); // the cached value
    expect(snapshot.providers[0]!.stale).toBe(false);
  });

  it("forces a fresh fetch for a provider named in refresh, even within the interval", async () => {
    const cached = cachedProvider("anthropic", 60); // within interval → would be served
    const h = harness({ seed: [cached] });
    const snapshot = await createManabars({ ports: h.ports, config: anthropicConfig }).getSnapshot({
      refresh: ["anthropic"],
    });

    expect(h.httpGets.length).toBe(1); // forced fetch happened
    expect(snapshot.providers[0]!.items.find((i) => i.id === "anthropic:session")!.usedPct).toBe(42); // fresh
    expect(h.cache.get(cacheKey("anthropic"))).toContain('"usedPct":42'); // cache updated
  });
});
