import type { FileSystem, HttpClient, Ports } from "../ports.js";
import { decodeJwtExpMs } from "./jwt.js";
import { atomicWriteFile, isExpired } from "./writeback.js";

/** Codex OAuth token endpoint + client id (verified against ai-usagebar). */
const REFRESH_URL = "https://auth.openai.com/oauth/token";
const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const SCOPE = "openid profile email";

/**
 * The subset of `~/.codex/auth.json` the core reads. The Codex CLI nests the
 * OAuth tokens under a `tokens` object. Refresh/write-back lands in a later
 * ticket; the skeleton path assumes a valid token.
 */
export interface OpenAICredentials {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  /** ChatGPT account id, sent as a header when present. */
  accountId: string | null;
  /** ISO 8601 expiry, or null. */
  expiresAt: string | null;
}

interface RawCodexCredentials {
  tokens?: {
    access_token?: unknown;
    refresh_token?: unknown;
    id_token?: unknown;
    account_id?: unknown;
    expires_at?: unknown;
  };
}

/** Read and validate the Codex credentials file. Never logs the token. */
export async function readOpenAICredentials(
  fs: FileSystem,
  path: string,
): Promise<OpenAICredentials> {
  const raw = await fs.readFile(path);
  let parsed: RawCodexCredentials;
  try {
    parsed = JSON.parse(raw) as RawCodexCredentials;
  } catch {
    throw new Error(`openai credentials at ${path}: not valid JSON`);
  }

  const tokens = parsed.tokens;
  if (!tokens || typeof tokens.access_token !== "string" || tokens.access_token.length === 0) {
    throw new Error(`openai credentials at ${path}: missing tokens.access_token`);
  }

  return {
    accessToken: tokens.access_token,
    refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
    idToken: typeof tokens.id_token === "string" ? tokens.id_token : null,
    accountId: typeof tokens.account_id === "string" ? tokens.account_id : null,
    expiresAt: typeof tokens.expires_at === "string" ? tokens.expires_at : null,
  };
}

interface RefreshedToken {
  accessToken: string;
  refreshToken: string;
  idToken: string | null;
  expiresAt: string | null;
}

/** Exchange the refresh token for a fresh access token (may rotate the refresh token). */
async function refreshOpenAIToken(
  http: HttpClient,
  refreshToken: string,
  now: Date,
): Promise<RefreshedToken> {
  const response = await http.post({
    url: REFRESH_URL,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: CLIENT_ID,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: SCOPE,
    }),
  });

  if (response.status !== 200) {
    throw new Error(`openai token refresh: HTTP ${response.status}`);
  }

  const parsed = JSON.parse(response.body) as {
    access_token?: unknown;
    refresh_token?: unknown;
    id_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof parsed.access_token !== "string" || parsed.access_token.length === 0) {
    throw new Error("openai token refresh: response missing access_token");
  }

  return {
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === "string" ? parsed.refresh_token : refreshToken,
    idToken: typeof parsed.id_token === "string" ? parsed.id_token : null,
    expiresAt:
      typeof parsed.expires_in === "number"
        ? new Date(now.getTime() + parsed.expires_in * 1000).toISOString()
        : null,
  };
}

/** Re-read, merge the fresh tokens into `tokens`, and write atomically. */
async function writeBackOpenAICredentials(
  fs: FileSystem,
  path: string,
  token: RefreshedToken,
): Promise<void> {
  const current = JSON.parse(await fs.readFile(path)) as { tokens?: Record<string, unknown> };
  const merged = {
    ...current,
    tokens: {
      ...current.tokens,
      access_token: token.accessToken,
      refresh_token: token.refreshToken,
      ...(token.idToken !== null ? { id_token: token.idToken } : {}),
      ...(token.expiresAt !== null ? { expires_at: token.expiresAt } : {}),
    },
  };
  await atomicWriteFile(fs, path, JSON.stringify(merged, null, 2));
}

/**
 * Read the Codex credentials, and if the access token is expired, proactively
 * refresh it and write the rotated tokens back to the shared file before
 * returning. A valid token is returned untouched. Logs never carry token values.
 */
export async function loadFreshOpenAICredentials(
  ports: Pick<Ports, "fs" | "http" | "logger">,
  path: string,
  now: Date,
): Promise<OpenAICredentials> {
  const credentials = await readOpenAICredentials(ports.fs, path);
  const parsedExpiry = credentials.expiresAt ? Date.parse(credentials.expiresAt) : Number.NaN;
  // The Codex file may omit expires_at, so fall back to the access token's JWT exp.
  const expiresAtMs = Number.isNaN(parsedExpiry)
    ? decodeJwtExpMs(credentials.accessToken)
    : parsedExpiry;
  if (!isExpired(expiresAtMs, now) || !credentials.refreshToken) {
    return credentials;
  }

  ports.logger.info("manabars: openai access token expired, refreshing");
  const token = await refreshOpenAIToken(ports.http, credentials.refreshToken, now);
  await writeBackOpenAICredentials(ports.fs, path, token);

  return {
    ...credentials,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    idToken: token.idToken ?? credentials.idToken,
    expiresAt: token.expiresAt ?? credentials.expiresAt,
  };
}

/**
 * Derive the plan name from the usage response's `plan_type` (e.g. "plus" →
 * "ChatGPT Plus"). Passes through a value that already names ChatGPT.
 */
export function deriveOpenAIPlan(planType: string | null): string | null {
  if (!planType) return null;
  const trimmed = planType.trim();
  if (trimmed.length === 0) return null;
  if (/chatgpt/i.test(trimmed)) return trimmed;
  return `ChatGPT ${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1).toLowerCase()}`;
}
