import type { CookieJar, Ports } from "../src/ports.js";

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

/**
 * The current endpoint shape: model-scoped weekly windows (e.g. Fable) live in
 * the `limits` array, while the legacy `seven_day_<model>` top-level keys are
 * now null. Session pairs with a five-hour group, everything else with weekly.
 */
export const ANTHROPIC_USAGE_LIMITS = JSON.stringify({
  five_hour: { utilization: 32, resets_at: "2026-07-09T18:00:00Z" },
  seven_day: { utilization: 21, resets_at: "2026-07-14T00:00:00Z" },
  seven_day_sonnet: null,
  limits: [
    { kind: "session", group: "session", percent: 32, resets_at: "2026-07-09T18:00:00Z", scope: null },
    { kind: "weekly_all", group: "weekly", percent: 21, resets_at: "2026-07-14T00:00:00Z", scope: null },
    {
      kind: "weekly_scoped",
      group: "weekly",
      percent: 2,
      resets_at: "2026-07-14T00:00:00Z",
      scope: { model: { id: null, display_name: "Fable" } },
    },
  ],
});

/** A valid Codex credentials file, as written by the Codex CLI. */
export const OPENAI_CREDENTIALS = JSON.stringify({
  tokens: {
    access_token: "fixture-openai-access-token",
    refresh_token: "fixture-openai-refresh-token",
    id_token: "fixture-openai-id-token",
    account_id: "acct_fixture_123",
    expires_at: "2100-01-01T00:00:00Z",
  },
});

/** A Claude credentials file whose access token has already expired. */
export const ANTHROPIC_CREDENTIALS_EXPIRED = JSON.stringify({
  claudeAiOauth: {
    accessToken: "stale-access-token",
    refreshToken: "old-refresh-token",
    expiresAt: 1000, // 1970 — long expired
    scopes: ["user:inference"],
    subscriptionType: "pro",
    rateLimitTier: "default_pro_5x",
  },
});

/** A Codex credentials file whose access token has already expired. */
export const OPENAI_CREDENTIALS_EXPIRED = JSON.stringify({
  tokens: {
    access_token: "stale-openai-access-token",
    refresh_token: "old-openai-refresh-token",
    id_token: "old-openai-id-token",
    account_id: "acct_fixture_123",
    expires_at: "2000-01-01T00:00:00Z",
  },
});

/** Unix-seconds reset instant shared by the Codex usage windows (2026-07-09T18:00:00Z). */
export const OPENAI_RESET_UNIX = 1783620000;

/** A trimmed but real-shaped `wham/usage` response. */
export const OPENAI_USAGE = JSON.stringify({
  plan_type: "plus",
  rate_limit: {
    primary_window: { used_percent: 55, reset_at: OPENAI_RESET_UNIX, limit_window_seconds: 18000 },
    secondary_window: { used_percent: 30, reset_at: OPENAI_RESET_UNIX, limit_window_seconds: 604800 },
  },
  code_review_rate_limit: {
    primary_window: { used_percent: 12, reset_at: OPENAI_RESET_UNIX, limit_window_seconds: 604800 },
  },
  credits: {
    balance: 12.5,
    has_credits: true,
    unlimited: false,
    approx_local_messages: [10, 20],
    approx_cloud_messages: [5, 8],
  },
});

/** Same shape but the plan is on unlimited credits. */
export const OPENAI_USAGE_UNLIMITED = JSON.stringify({
  plan_type: "pro",
  rate_limit: {
    primary_window: { used_percent: 40, reset_at: OPENAI_RESET_UNIX, limit_window_seconds: 18000 },
    secondary_window: { used_percent: 20, reset_at: OPENAI_RESET_UNIX, limit_window_seconds: 604800 },
  },
  credits: { balance: 0, has_credits: false, unlimited: true },
});

/**
 * A trimmed but real-shaped `/api/v1/auth/key` response for a capped key:
 * 25 USD used against a 100 USD spending limit → usedPct 25.
 */
export const OPENROUTER_KEY_CAPPED = JSON.stringify({
  data: {
    label: "sk-or-fixture",
    usage: 25,
    limit: 100,
    limit_remaining: 75,
    is_free_tier: false,
  },
});

/** Same shape for a key with no spending limit (uncapped). */
export const OPENROUTER_KEY_UNCAPPED = JSON.stringify({
  data: {
    label: "sk-or-fixture",
    usage: 42.5,
    limit: null,
    limit_remaining: null,
    is_free_tier: false,
  },
});

/**
 * A trimmed but real-shaped `/api/monitor/usage/quota/limit` response for the
 * GLM Coding Plan: the 5-hour rolling token window (unit=3), the weekly token
 * window (unit=6), and the monthly MCP/tool call quota (TIME_LIMIT, which the
 * parser ignores). `level` is the plan tier. `nextResetTime` is ms since epoch.
 */
export const ZAI_USAGE = JSON.stringify({
  code: 200,
  msg: "Success",
  data: {
    limits: [
      { type: "TIME_LIMIT", unit: 5, number: 1, usage: 100, currentValue: 28, percentage: 28, nextResetTime: 1772615765983 },
      // 5-hour window resets 2026-07-09T18:00:00Z (1783620000000 ms).
      { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 44, nextResetTime: 1783620000000 },
      // Weekly window resets 2026-07-14T00:00:00Z (1783987200000 ms).
      { type: "TOKENS_LIMIT", unit: 6, usage: 500000, currentValue: 120000, percentage: 24, nextResetTime: 1783987200000 },
    ],
    level: "pro",
  },
  success: true,
});

/** Same shape but the 5-hour window is exhausted and the weekly is in the warn band. */
export const ZAI_USAGE_HIGH = JSON.stringify({
  code: 200,
  msg: "Success",
  data: {
    limits: [
      { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 100, nextResetTime: 1783620000000 },
      { type: "TOKENS_LIMIT", unit: 6, usage: 500000, currentValue: 425000, percentage: 85, nextResetTime: 1783987200000 },
    ],
    level: "max",
  },
  success: true,
});

/** A valid (non-expired) Gemini credentials file, as written by the Gemini CLI. */
export const GOOGLE_CREDENTIALS = JSON.stringify({
  access_token: "fixture-google-access-token",
  refresh_token: "fixture-google-refresh-token",
  id_token: "fixture-google-id-token",
  scope: "https://www.googleapis.com/auth/cloud-platform",
  token_type: "Bearer",
  // Far in the future so the happy path never needs to refresh (epoch ms).
  expiry_date: 4102444800000, // 2100-01-01
});

/** A Gemini credentials file whose access token has already expired. */
export const GOOGLE_CREDENTIALS_EXPIRED = JSON.stringify({
  access_token: "stale-google-access-token",
  refresh_token: "old-google-refresh-token",
  id_token: "old-google-id-token",
  scope: "https://www.googleapis.com/auth/cloud-platform",
  token_type: "Bearer",
  expiry_date: 1000, // 1970 — long expired
});

/**
 * A trimmed but real-shaped `retrieveUserQuota` response: the aggregate daily
 * request quota plus two per-model buckets. `remainingFraction` is the fraction
 * still available, so used% is 1 − fraction (0.7 → 30%, 0.55 → 45%, 0.9 → 10%).
 * Reset is the next UTC midnight after FIXED_NOW.
 */
export const GOOGLE_QUOTA = JSON.stringify({
  buckets: [
    { tokenType: "REQUESTS", remainingFraction: 0.7, resetTime: "2026-07-10T00:00:00Z" },
    { tokenType: "REQUESTS", modelId: "gemini-2.5-pro", remainingFraction: 0.55, resetTime: "2026-07-10T00:00:00Z" },
    { tokenType: "REQUESTS", modelId: "gemini-2.5-flash", remainingFraction: 0.9, resetTime: "2026-07-10T00:00:00Z" },
  ],
});

/** Same shape but the aggregate daily quota is exhausted and Pro is in warn. */
export const GOOGLE_QUOTA_HIGH = JSON.stringify({
  buckets: [
    { tokenType: "REQUESTS", remainingFraction: 0, resetTime: "2026-07-10T00:00:00Z" },
    { tokenType: "REQUESTS", modelId: "gemini-2.5-pro", remainingFraction: 0.15, resetTime: "2026-07-10T00:00:00Z" },
  ],
});

/** A trimmed but real-shaped `loadCodeAssist` response carrying the plan tier. */
export const GOOGLE_LOAD = JSON.stringify({
  currentTier: { id: "legacy-tier", name: "Google AI Pro" },
});

/** Same, for the Ultra tier (pairs with GOOGLE_QUOTA_HIGH). */
export const GOOGLE_LOAD_ULTRA = JSON.stringify({
  currentTier: { name: "Google AI Ultra" },
});

/**
 * A GitHub Copilot `apps.json`, as written by the official device-flow sign-in:
 * a map keyed by `"<host>:<app-id>"` whose value carries the `oauth_token`.
 */
export const COPILOT_CREDENTIALS = JSON.stringify({
  "github.com:Iv1.b507a08c87ecfe98": {
    user: "octocat",
    oauth_token: "gho_fixture_copilot_token",
    githubAppId: "Iv1.b507a08c87ecfe98",
  },
});

/**
 * A trimmed but real-shaped `copilot_internal/user` response on a Pro plan:
 * the monthly premium-requests pool is capped (300 included, 75 remaining →
 * 225 used, 75%), while completions are unlimited (uncapped). `quota_reset_date`
 * is the monthly reset (a date-only string → UTC midnight).
 */
export const COPILOT_USAGE = JSON.stringify({
  copilot_plan: "individual",
  quota_reset_date: "2026-08-01",
  quota_snapshots: {
    premium_interactions: { entitlement: 300, remaining: 75, unlimited: false, percent_remaining: 25 },
    completions: { entitlement: 0, remaining: 0, unlimited: true, percent_remaining: 100 },
  },
});

/** Same shape but the premium-requests pool itself is unlimited (Business). */
export const COPILOT_USAGE_UNLIMITED = JSON.stringify({
  copilot_plan: "business",
  quota_reset_date: "2026-08-01",
  quota_snapshots: {
    premium_interactions: { entitlement: 0, remaining: 0, unlimited: true, percent_remaining: 100 },
  },
});

/**
 * A cursor.com session cookie value, shaped `{userId}::{jwt}`. The client
 * extracts the leading user id for the `?user=` param on the usage call.
 */
export const CURSOR_SESSION_COOKIE = "user_fixture_123::eyJhbGciOiJI.fixture.jwt";

/**
 * A trimmed but real-shaped `/api/usage` response for a request-based account:
 * 150 of 500 included requests used (usedPct 30). `startOfMonth` sets the billing
 * cycle start; the reset is one calendar month later (2026-08-01T00:00:00Z).
 */
export const CURSOR_USAGE = JSON.stringify({
  "gpt-4": { numRequests: 150, maxRequestUsage: 500 },
  "gpt-3.5-turbo": { numRequests: 40, maxRequestUsage: 0 },
  startOfMonth: "2026-07-01T00:00:00.000Z",
});

/** Same shape but the included-requests pool is in the warn band (90%). */
export const CURSOR_USAGE_HIGH = JSON.stringify({
  "gpt-4": { numRequests: 450, maxRequestUsage: 500 },
  startOfMonth: "2026-07-01T00:00:00.000Z",
});

/**
 * A usage-based (new) account: no fixed request cap, so the requests item is
 * skipped; usage-dollars come from the stripe payload instead.
 */
export const CURSOR_USAGE_USAGE_BASED = JSON.stringify({
  "gpt-4": { numRequests: 0, maxRequestUsage: 0 },
  startOfMonth: "2026-07-01T00:00:00.000Z",
});

/** A trimmed `/api/auth/stripe` response: a request-based Pro membership. */
export const CURSOR_STRIPE = JSON.stringify({
  membershipType: "pro",
});

/** A usage-based Pro+ membership: $12.50 month-to-date against a $20 budget. */
export const CURSOR_STRIPE_USAGE_BASED = JSON.stringify({
  membershipType: "pro_plus",
  usageBasedCurrentSpend: 12.5,
  usageBasedLimit: 20,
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
        if (path.includes(".codex")) return OPENAI_CREDENTIALS;
        if (path.includes(".gemini")) return GOOGLE_CREDENTIALS;
        if (path.includes("github-copilot")) return COPILOT_CREDENTIALS;
        throw new Error(`unexpected readFile: ${path}`);
      },
      writeFile: async () => {
        throw new Error("no write expected in this test");
      },
      rename: async () => {
        throw new Error("no rename expected in this test");
      },
    },
    http: {
      get: async (request) => {
        httpLog.requests.push({ url: request.url, headers: request.headers });
        if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
        if (request.url.includes("chatgpt.com")) return { status: 200, body: OPENAI_USAGE };
        if (request.url.includes("openrouter.ai")) return { status: 200, body: OPENROUTER_KEY_CAPPED };
        if (request.url.includes("z.ai")) return { status: 200, body: ZAI_USAGE };
        if (request.url.includes("copilot_internal")) return { status: 200, body: COPILOT_USAGE };
        if (request.url.includes("cursor.com/api/auth/stripe")) return { status: 200, body: CURSOR_STRIPE };
        if (request.url.includes("cursor.com/api/usage")) return { status: 200, body: CURSOR_USAGE };
        throw new Error(`unexpected http get: ${request.url}`);
      },
      post: async (request) => {
        // The Gemini Code Assist endpoints are POSTs; serve them here. Token
        // refreshes (also POSTs) are not seeded by default, so they still surface.
        httpLog.requests.push({ url: request.url, headers: request.headers });
        if (request.url.includes("retrieveUserQuota")) return { status: 200, body: GOOGLE_QUOTA };
        if (request.url.includes("loadCodeAssist")) return { status: 200, body: GOOGLE_LOAD };
        throw new Error(`no token refresh expected in this test: ${request.url}`);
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

/** Record of the cookies the core asked for, for assertions. */
export interface CookieLog {
  requests: { domain: string; name: string }[];
}

/**
 * Build a mock `cookies` port that returns `value` for any lookup (or null when
 * `value` is null), logging every request. Kept out of the default `makePorts`
 * set so the "no cookie source" case is the default and cursor tests opt in.
 */
export function makeCookies(value: string | null): { cookies: CookieJar; cookieLog: CookieLog } {
  const cookieLog: CookieLog = { requests: [] };
  const cookies: CookieJar = {
    getCookie: async (domain: string, name: string) => {
      cookieLog.requests.push({ domain, name });
      return value;
    },
  };
  return { cookies, cookieLog };
}
