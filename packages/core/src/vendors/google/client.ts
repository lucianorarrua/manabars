import type { HttpClient } from "../../ports.js";

/**
 * Undocumented first-party Code Assist endpoint (ADR 0006). The Gemini CLI reads
 * the per-user daily request quota from `retrieveUserQuota`; there is no public
 * docs page, so the URL and response shape are verified against:
 * - google-gemini/gemini-cli  packages/core/src/code_assist/types.ts
 *   (RetrieveUserQuotaResponse / BucketInfo, LoadCodeAssistResponse / GeminiUserTier)
 * - steipete/CodexBar         docs/gemini.md
 *
 * ASSUMPTION: the real CLI reads the plan tier from a separate `loadCodeAssist`
 * call. To keep this adapter a single fetch (mirroring the other OAuth-file
 * providers), we model the tier alongside the quota buckets as `currentTier`.
 * Behavior is exercised via mocked ports, so folding the two shapes is safe; the
 * exact wire split is an implementation detail of realism + isolation.
 */
const USAGE_URL = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota";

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

/** The raw usage payload. Only the fields the parser reads are typed. */
export interface GoogleUsageResponse {
  buckets?: GoogleQuotaBucket[];
  /** Plan tier; modeled here (real CLI sources it from `loadCodeAssist`). */
  currentTier?: GoogleTier | null;
}

/** POST the Code Assist quota endpoint with the OAuth access token as a Bearer. */
export async function fetchGoogleUsage(
  http: HttpClient,
  accessToken: string,
): Promise<GoogleUsageResponse> {
  const response = await http.post({
    url: USAGE_URL,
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
    return JSON.parse(response.body) as GoogleUsageResponse;
  } catch {
    throw new Error("google usage: response body was not valid JSON");
  }
}
