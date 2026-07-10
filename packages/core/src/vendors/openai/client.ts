import type { HttpClient } from "../../ports.js";

/** Undocumented first-party endpoint (ADR 0006), verified against ai-usagebar. */
const USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

/**
 * One rate-limit window. `reset_at` is unix seconds. `limit_window_seconds` and
 * `reset_after_seconds` carry the window duration used by pace computation.
 */
export interface OpenAIWindow {
  used_percent: number;
  reset_at?: number | null;
  reset_after_seconds?: number | null;
  limit_window_seconds?: number | null;
}

/** The credits balance object. Codex reports a spendable balance, not a cap. */
export interface OpenAICredits {
  balance?: number | string | null;
  unlimited?: boolean;
}

/** The raw usage payload. Only the fields the parser reads are typed. */
export interface OpenAIUsageResponse {
  plan_type?: string | null;
  rate_limit?: {
    primary_window?: OpenAIWindow;
    secondary_window?: OpenAIWindow;
  };
  code_review_rate_limit?: {
    primary_window?: OpenAIWindow;
  };
  credits?: OpenAICredits;
}

/** GET the usage endpoint with the Bearer token and Codex identity headers. */
export async function fetchOpenAIUsage(
  http: HttpClient,
  accessToken: string,
  accountId: string | null,
): Promise<OpenAIUsageResponse> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "User-Agent": "codex-cli",
  };
  if (accountId) headers["ChatGPT-Account-Id"] = accountId;

  const response = await http.get({ url: USAGE_URL, headers });

  if (response.status !== 200) {
    throw new Error(`openai usage: HTTP ${response.status}`);
  }

  try {
    return JSON.parse(response.body) as OpenAIUsageResponse;
  } catch {
    throw new Error("openai usage: response body was not valid JSON");
  }
}
