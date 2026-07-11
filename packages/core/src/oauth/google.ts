import type { FileSystem, HttpClient, Ports } from "../ports.js";
import { decodeJwtExpMs } from "./jwt.js";
import { atomicWriteFile, isExpired } from "./writeback.js";

/**
 * Gemini CLI OAuth (ADR 0006). The Gemini CLI logs in as a Google "installed
 * application"; its client id + secret are PUBLIC and committed to the
 * open-source repo (they identify the app, they are not user secrets), so it is
 * safe to embed them here. Verified 2026-07 against:
 * - google-gemini/gemini-cli  packages/core/src/code_assist/oauth2.ts
 * - steipete/CodexBar         docs/gemini.md
 * Refresh uses Google's standard OAuth 2.0 token endpoint, which expects a
 * form-urlencoded body (not JSON).
 */
const REFRESH_URL = "https://oauth2.googleapis.com/token";
const CLIENT_ID = "681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com";
const CLIENT_SECRET = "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";

/**
 * The subset of `~/.gemini/oauth_creds.json` the core reads. The Gemini CLI
 * writes a flat Google OAuth token object; `expiry_date` is epoch milliseconds.
 */
export interface GoogleCredentials {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  /** Epoch milliseconds the access token expires (`expiry_date`). */
  expiresAt: number | null;
}

interface RawGoogleCredentials {
  access_token?: unknown;
  refresh_token?: unknown;
  id_token?: unknown;
  /** Epoch milliseconds (Google's `expiry_date`), not ISO. */
  expiry_date?: unknown;
}

/** Read and validate the Gemini credentials file. Never logs the token. */
export async function readGoogleCredentials(
  fs: FileSystem,
  path: string,
): Promise<GoogleCredentials> {
  const raw = await fs.readFile(path);
  let parsed: RawGoogleCredentials;
  try {
    parsed = JSON.parse(raw) as RawGoogleCredentials;
  } catch {
    throw new Error(`google credentials at ${path}: not valid JSON`);
  }

  if (typeof parsed.access_token !== "string" || parsed.access_token.length === 0) {
    throw new Error(`google credentials at ${path}: missing access_token`);
  }

  return {
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === "string" ? parsed.refresh_token : null,
    idToken: typeof parsed.id_token === "string" ? parsed.id_token : null,
    expiresAt: typeof parsed.expiry_date === "number" ? parsed.expiry_date : null,
  };
}

/** Encode a flat string map as an `application/x-www-form-urlencoded` body. */
function formEncode(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
}

interface RefreshedToken {
  accessToken: string;
  refreshToken: string;
  idToken: string | null;
  /** Epoch milliseconds; recomputed from the response's `expires_in`. */
  expiresAt: number | null;
}

/**
 * Exchange the refresh token for a fresh access token. Google's token endpoint
 * does NOT return a new refresh token on a refresh grant, so we keep the
 * existing one. Recomputes `expiry_date` from `expires_in`.
 */
export async function refreshGoogleToken(
  http: HttpClient,
  refreshToken: string,
  now: Date,
): Promise<RefreshedToken> {
  const response = await http.post({
    url: REFRESH_URL,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    // Google's token endpoint expects a form-urlencoded body. Built by hand to
    // avoid depending on a platform global (the core also runs under GJS).
    body: formEncode({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });

  if (response.status !== 200) {
    throw new Error(`google token refresh: HTTP ${response.status}`);
  }

  const parsed = JSON.parse(response.body) as {
    access_token?: unknown;
    refresh_token?: unknown;
    id_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof parsed.access_token !== "string" || parsed.access_token.length === 0) {
    throw new Error("google token refresh: response missing access_token");
  }

  return {
    accessToken: parsed.access_token,
    // Google omits refresh_token on refresh; keep the one we already hold.
    refreshToken: typeof parsed.refresh_token === "string" ? parsed.refresh_token : refreshToken,
    idToken: typeof parsed.id_token === "string" ? parsed.id_token : null,
    expiresAt:
      typeof parsed.expires_in === "number" ? now.getTime() + parsed.expires_in * 1000 : null,
  };
}

/**
 * Re-read the file, merge the fresh tokens into the SAME flat object, and write
 * atomically. Unknown fields (`scope`, `token_type`, …) are preserved so the
 * official Gemini CLI keeps working (ADR 0002).
 */
export async function writeBackGoogleCredentials(
  fs: FileSystem,
  path: string,
  token: RefreshedToken,
): Promise<void> {
  const current = JSON.parse(await fs.readFile(path)) as Record<string, unknown>;
  const merged = {
    ...current,
    access_token: token.accessToken,
    refresh_token: token.refreshToken,
    ...(token.idToken !== null ? { id_token: token.idToken } : {}),
    ...(token.expiresAt !== null ? { expiry_date: token.expiresAt } : {}),
  };
  await atomicWriteFile(fs, path, JSON.stringify(merged, null, 2));
}

/**
 * Read the Gemini credentials, and if the access token is expired, proactively
 * refresh it and write the rotated tokens back to the shared file before
 * returning. A valid token is returned untouched (no refresh, no write). Logs
 * never carry token values.
 */
export async function loadFreshGoogleCredentials(
  ports: Pick<Ports, "fs" | "http" | "logger">,
  path: string,
  now: Date,
): Promise<GoogleCredentials> {
  const credentials = await readGoogleCredentials(ports.fs, path);
  // The Google access token is opaque (not a JWT); fall back to the id_token's
  // `exp` when the file carries no explicit `expiry_date`.
  const expiresAtMs = credentials.expiresAt ?? decodeJwtExpMs(credentials.idToken);
  if (!isExpired(expiresAtMs, now) || !credentials.refreshToken) {
    return credentials;
  }

  ports.logger.info("manabars: google access token expired, refreshing");
  const token = await refreshGoogleToken(ports.http, credentials.refreshToken, now);
  await writeBackGoogleCredentials(ports.fs, path, token);

  return {
    ...credentials,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    idToken: token.idToken ?? credentials.idToken,
    expiresAt: token.expiresAt ?? credentials.expiresAt,
  };
}

/**
 * Derive the display plan from the Code Assist tier (`currentTier.name` or its
 * id). Maps the paid tiers to their consumer names — "AI Ultra" / "AI Pro" —
 * and the free tier to "Free". An unrecognized non-empty tier passes through;
 * an absent tier yields null so the UI shows no plan rather than an invented one.
 */
export function deriveGooglePlan(tier: string | null): string | null {
  if (!tier) return null;
  const trimmed = tier.trim();
  if (trimmed.length === 0) return null;
  const lower = trimmed.toLowerCase();
  if (lower.includes("ultra")) return "AI Ultra";
  if (lower.includes("pro")) return "AI Pro";
  if (lower.includes("free")) return "Free";
  return trimmed;
}
