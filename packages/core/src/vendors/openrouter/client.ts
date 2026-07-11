import type { HttpClient } from "../../ports.js";

/**
 * Public, documented endpoint (ADR 0006 does NOT apply — it is stable).
 * GET https://openrouter.ai/api/v1/auth/key returns the key's credit state.
 * Docs: https://openrouter.ai/docs/api/reference/limits
 */
const KEY_URL = "https://openrouter.ai/api/v1/auth/key";

/**
 * The `data` object of the auth/key response. Only the fields the parser reads
 * are typed. `usage` is credits used (USD, all-time); `limit` is the key's
 * spending cap in USD, or `null` when the key has no spending limit (uncapped).
 */
export interface OpenRouterKeyData {
  label?: string | null;
  usage?: number | null;
  limit?: number | null;
  limit_remaining?: number | null;
  is_free_tier?: boolean;
}

/** The raw auth/key payload envelope. */
export interface OpenRouterKeyResponse {
  data?: OpenRouterKeyData;
}

/** GET the auth/key endpoint with the API key as a Bearer token. */
export async function fetchOpenRouterKey(
  http: HttpClient,
  apiKey: string,
): Promise<OpenRouterKeyResponse> {
  const response = await http.get({
    url: KEY_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (response.status !== 200) {
    throw new Error(`openrouter usage: HTTP ${response.status}`);
  }

  try {
    return JSON.parse(response.body) as OpenRouterKeyResponse;
  } catch {
    throw new Error("openrouter usage: response body was not valid JSON");
  }
}
