import type { HttpClient } from "../../ports.js";

/**
 * Undocumented first-party Code Assist endpoints (ADR 0006). The daily request
 * quota and the plan tier live behind two calls; there is no public docs page,
 * so the URLs and response shapes are verified against:
 * - google-gemini/gemini-cli  packages/core/src/code_assist/types.ts
 *   (RetrieveUserQuotaResponse / BucketInfo, LoadCodeAssistResponse / GeminiUserTier)
 * - steipete/CodexBar         docs/gemini.md
 *
 * `retrieveUserQuota` gives the quota buckets and is HARD-FAIL: a bad response
 * degrades the whole provider to an error. `loadCodeAssist` gives the plan tier
 * and is BEST-EFFORT: any failure yields a null tier so the quota bars — the
 * primary value — are never blanked by a tier-endpoint hiccup.
 */
const QUOTA_URL = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota";
const LOAD_URL = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";

/**
 * One daily-quota bucket. `remainingFraction` is 0–1 (fraction still available;
 * used = 1 − remaining). `resetTime` is an ISO 8601 instant. `modelId` marks a
 * per-model bucket (absent → the aggregate daily request quota). `tokenType`
 * discriminates request vs. token buckets (e.g. "REQUESTS").
 */
export interface GoogleQuotaBucket {
  modelId?: string | null;
  remainingFraction?: number | null;
  resetTime?: string | null;
  tokenType?: string | null;
}

/** The Code Assist tier (`id` like "free-tier"; `name` like "Google AI Pro"). */
export interface GoogleTier {
  id?: string | null;
  name?: string | null;
}

/** The raw `retrieveUserQuota` wire response. */
interface RetrieveUserQuotaResponse {
  buckets?: GoogleQuotaBucket[];
}

/** The raw `loadCodeAssist` wire response (only the tier is read). */
interface LoadCodeAssistResponse {
  currentTier?: GoogleTier | null;
}

/** The combined usage view the parser + plan derivation consume. */
export interface GoogleUsageResponse {
  buckets?: GoogleQuotaBucket[];
  currentTier?: GoogleTier | null;
}

/**
 * Fetch the daily quota buckets (hard-fail) then the plan tier (best-effort).
 * The quota call runs first so its hard-fail short-circuits before the
 * best-effort tier call; a tier failure only nulls the plan.
 */
export async function fetchGoogleUsage(
  http: HttpClient,
  accessToken: string,
): Promise<GoogleUsageResponse> {
  const buckets = await fetchQuota(http, accessToken);
  const currentTier = await fetchTier(http, accessToken);
  return { buckets, currentTier };
}

/** POST `retrieveUserQuota` (Bearer). Hard-fail: throws on any bad response. */
async function fetchQuota(
  http: HttpClient,
  accessToken: string,
): Promise<GoogleQuotaBucket[] | undefined> {
  const response = await http.post({
    url: QUOTA_URL,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });

  if (response.status !== 200) {
    throw new Error(`google usage: HTTP ${response.status}`);
  }

  try {
    return (JSON.parse(response.body) as RetrieveUserQuotaResponse).buckets;
  } catch {
    throw new Error("google usage: response body was not valid JSON");
  }
}

/**
 * POST `loadCodeAssist` (Bearer). Best-effort: any failure (non-200, bad JSON,
 * transport throw) yields `null` so the plan degrades gracefully to null without
 * touching the quota bars.
 */
async function fetchTier(http: HttpClient, accessToken: string): Promise<GoogleTier | null> {
  try {
    const response = await http.post({
      url: LOAD_URL,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (response.status !== 200) return null;
    return (JSON.parse(response.body) as LoadCodeAssistResponse).currentTier ?? null;
  } catch {
    return null;
  }
}
