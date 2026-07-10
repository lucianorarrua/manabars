import type { Ports } from "../src/ports.js";

/** A valid (non-expired) Claude credentials file, as written by the Claude CLI. */
export const ANTHROPIC_CREDENTIALS = JSON.stringify({
  claudeAiOauth: {
    accessToken: "fixture-access-token",
    refreshToken: "fixture-refresh-token",
    // Far in the future so the skeleton never needs to refresh.
    expiresAt: 4102444800000, // 2100-01-01
    scopes: ["user:inference", "user:profile"],
    subscriptionType: "pro",
    rateLimitTier: "default_pro_5x",
  },
});

/** A trimmed but real-shaped `/api/oauth/usage` response. */
export const ANTHROPIC_USAGE = JSON.stringify({
  five_hour: { utilization: 42, resets_at: "2026-07-09T18:00:00Z" },
  seven_day: { utilization: 18, resets_at: "2026-07-14T00:00:00Z" },
  seven_day_sonnet: { utilization: 23, resets_at: "2026-07-14T00:00:00Z" },
});

/** Same shape, but the weekly window is in the warn band and session is exhausted. */
export const ANTHROPIC_USAGE_HIGH = JSON.stringify({
  five_hour: { utilization: 100, resets_at: "2026-07-09T18:00:00Z" },
  seven_day: { utilization: 85, resets_at: "2026-07-14T00:00:00Z" },
  seven_day_sonnet: { utilization: 23, resets_at: "2026-07-14T00:00:00Z" },
});

export const FIXED_NOW = new Date("2026-07-09T14:00:00Z");

/** Record of the HTTP requests the core issued, for assertions. */
export interface HttpLog {
  requests: { url: string; headers?: Record<string, string> }[];
}

/**
 * Build a full set of mocked ports. Callers override pieces via `overrides`.
 * No real disk or network is ever touched.
 */
export function makePorts(overrides: Partial<Ports> = {}): { ports: Ports; httpLog: HttpLog } {
  const httpLog: HttpLog = { requests: [] };

  const ports: Ports = {
    fs: {
      readFile: async (path: string) => {
        if (path.includes(".claude")) return ANTHROPIC_CREDENTIALS;
        throw new Error(`unexpected readFile: ${path}`);
      },
      writeFile: async () => {
        throw new Error("skeleton must not write files");
      },
    },
    http: {
      get: async (request) => {
        httpLog.requests.push({ url: request.url, headers: request.headers });
        return { status: 200, body: ANTHROPIC_USAGE };
      },
    },
    clock: { now: () => FIXED_NOW },
    cache: {
      get: async () => null,
      set: async () => {},
    },
    settings: {
      get: async () => null,
      set: async () => {},
    },
    logger: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    ...overrides,
  };

  return { ports, httpLog };
}
