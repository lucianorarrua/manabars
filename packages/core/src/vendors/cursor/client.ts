import type { HttpClient } from "../../ports.js";

/**
 * Undocumented first-party endpoints (ADR 0006). Cursor exposes no public usage
 * API — a `crsr_…` API key cannot read plan usage; that data lives behind the
 * cursor.com web session (the `WorkosCursorSessionToken` cookie the browser and
 * desktop app use). The URLs and response shapes below are verified against the
 * dashboard's own network traffic and open-source usage trackers:
 * - robinebers/openusage        (docs/providers/cursor.md — api/usage + api/auth/stripe)
 * - Sammy970/cursor-usage-extension (auth/usage: numRequests / maxRequestUsage / startOfMonth)
 * - Tendo33/cursor-usage-tracker    (cookie "WorkosCursorSessionToken={userId}::{token}")
 *
 * The session cookie value is `{userId}::{jwt}` (the "::" is URL-encoded as
 * "%3A%3A" in the raw cookie). The legacy request-based usage endpoint wants the
 * user id as a `?user=` query param; auth is the cookie itself on both calls.
 */
const USAGE_URL = "https://cursor.com/api/usage";
const STRIPE_URL = "https://cursor.com/api/auth/stripe";

/** The name of the cursor.com browser session cookie. */
export const CURSOR_COOKIE_NAME = "WorkosCursorSessionToken";
/** The domain the cookie is scoped to. */
export const CURSOR_COOKIE_DOMAIN = "cursor.com";

/**
 * One model's request bucket in the `/api/usage` response. Cursor keys the
 * headline included-requests pool under `"gpt-4"`; `numRequests` is used this
 * cycle and `maxRequestUsage` the included cap (null/0 on usage-based accounts,
 * which have no fixed request cap).
 */
export interface CursorModelUsage {
  numRequests?: number | null;
  maxRequestUsage?: number | null;
}

/**
 * The `/api/usage` payload. `startOfMonth` is the ISO start of the current
 * billing cycle; the cycle resets one calendar month later. Only the fields the
 * parser reads are typed.
 */
export interface CursorUsageResponse {
  "gpt-4"?: CursorModelUsage;
  startOfMonth?: string | null;
}

/**
 * The `/api/auth/stripe` payload. `membershipType` is the plan tier
 * ("free"/"pro"/"pro_plus"/"ultra", plus trial/enterprise variants).
 *
 * Usage-based (new) plans meter spend in USD rather than a fixed request count.
 * When present, `usageBasedCurrentSpend` is month-to-date spend and
 * `usageBasedLimit` the included/hard budget — both in USD. These fields are a
 * documented assumption (ADR 0006): they are absent on request-based (legacy)
 * accounts, in which case the parser emits no usage-dollars item.
 */
export interface CursorStripeResponse {
  membershipType?: string | null;
  usageBasedCurrentSpend?: number | null;
  usageBasedLimit?: number | null;
}

/** Both raw payloads the parser needs, fetched together. */
export interface CursorUsageBundle {
  usage: CursorUsageResponse;
  membership: CursorStripeResponse;
}

/**
 * Extract the numeric user id from the session cookie value (`{userId}::{jwt}`),
 * tolerating the URL-encoded separator (`%3A%3A`). Returns null when the token
 * carries no separator (the usage call then omits the `?user=` param).
 */
export function extractCursorUserId(sessionToken: string): string | null {
  for (const sep of ["::", "%3A%3A"]) {
    const idx = sessionToken.indexOf(sep);
    if (idx > 0) return sessionToken.slice(0, idx);
  }
  return null;
}

/**
 * Fetch Cursor plan usage with the browser session cookie. Sends the cookie as a
 * `Cookie: WorkosCursorSessionToken=<value>` header on each GET. An expired
 * session (401/403) throws the actionable "log in to cursor.com" message; any
 * other non-200 throws `cursor usage: HTTP <status>`, and an unparseable body
 * throws `cursor usage: response body was not valid JSON`.
 */
export async function fetchCursorUsage(
  http: HttpClient,
  sessionToken: string,
): Promise<CursorUsageBundle> {
  const headers = { Cookie: `${CURSOR_COOKIE_NAME}=${sessionToken}` };
  const userId = extractCursorUserId(sessionToken);
  const usageUrl = userId ? `${USAGE_URL}?user=${encodeURIComponent(userId)}` : USAGE_URL;

  const usage = await getJson<CursorUsageResponse>(http, usageUrl, headers);
  const membership = await getJson<CursorStripeResponse>(http, STRIPE_URL, headers);

  return { usage, membership };
}

async function getJson<T>(
  http: HttpClient,
  url: string,
  headers: Record<string, string>,
): Promise<T> {
  const response = await http.get({ url, headers });
  if (response.status !== 200) {
    // An expired/invalid browser session is the common failure here; Cursor
    // answers the cookie-authed endpoints with 401/403. Surface the actionable
    // "log in" guidance for that case rather than a bare status code.
    if (response.status === 401 || response.status === 403) {
      throw new Error("cursor: cursor.com session expired — log in to cursor.com in your browser");
    }
    throw new Error(`cursor usage: HTTP ${response.status}`);
  }
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new Error("cursor usage: response body was not valid JSON");
  }
}
