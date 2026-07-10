import type { HttpClient } from "../../ports.js";

// HTTP transport for the Anthropic usage endpoint. Normalization lives in
// parser.ts; together with index.ts they form the "adapter" (CONTEXT.md).

/** Undocumented first-party endpoint (ADR 0006), verified against ai-usagebar. */
const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const OAUTH_BETA_HEADER = "oauth-2025-04-20";

/**
 * One window of the `/api/oauth/usage` response: a utilization percent and a
 * reset instant, no absolute limits (ADR 0001).
 */
export interface AnthropicWindow {
  utilization: number;
  resets_at: string | null;
}

/** The raw usage payload. Only the windows the skeleton reads are typed. */
export interface AnthropicUsageResponse {
  five_hour?: AnthropicWindow;
  seven_day?: AnthropicWindow;
  seven_day_sonnet?: AnthropicWindow;
}

/** GET the usage endpoint with the OAuth Bearer token and beta header. */
export async function fetchAnthropicUsage(
  http: HttpClient,
  accessToken: string,
): Promise<AnthropicUsageResponse> {
  const response = await http.get({
    url: USAGE_URL,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "anthropic-beta": OAUTH_BETA_HEADER,
    },
  });

  if (response.status !== 200) {
    throw new Error(`anthropic usage: HTTP ${response.status}`);
  }

  try {
    return JSON.parse(response.body) as AnthropicUsageResponse;
  } catch {
    throw new Error("anthropic usage: response body was not valid JSON");
  }
}
