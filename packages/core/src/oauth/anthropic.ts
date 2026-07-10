import type { FileSystem, HttpClient, Ports } from "../ports.js";
import { decodeJwtExpMs } from "./jwt.js";
import { atomicWriteFile, isExpired } from "./writeback.js";

/** Claude CLI OAuth token endpoint + client id (verified against ai-usagebar). */
const REFRESH_URL = "https://platform.claude.com/v1/oauth/token";
const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";

/**
 * The subset of `~/.claude/.credentials.json` the core reads. The Claude CLI
 * writes the token under a `claudeAiOauth` object. Refresh (decoding `exp`,
 * rewriting the file) lands in a later ticket; the skeleton assumes a valid token.
 */
export interface AnthropicCredentials {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds the access token expires. */
  expiresAt: number | null;
  /** Subscription tier, e.g. "pro" / "max"; drives the plan name. */
  subscriptionType: string | null;
  /** Rate-limit tier string; carries the plan multiplier ("5x" / "20x"). */
  rateLimitTier: string | null;
}

interface RawClaudeCredentials {
  claudeAiOauth?: {
    accessToken?: unknown;
    refreshToken?: unknown;
    expiresAt?: unknown;
    subscriptionType?: unknown;
    rateLimitTier?: unknown;
  };
}

/** Read and validate the Claude credentials file. Never logs the token. */
export async function readAnthropicCredentials(
  fs: FileSystem,
  path: string,
): Promise<AnthropicCredentials> {
  const raw = await fs.readFile(path);
  let parsed: RawClaudeCredentials;
  try {
    parsed = JSON.parse(raw) as RawClaudeCredentials;
  } catch {
    throw new Error(`anthropic credentials at ${path}: not valid JSON`);
  }

  const oauth = parsed.claudeAiOauth;
  if (!oauth || typeof oauth.accessToken !== "string" || oauth.accessToken.length === 0) {
    throw new Error(`anthropic credentials at ${path}: missing claudeAiOauth.accessToken`);
  }

  return {
    accessToken: oauth.accessToken,
    refreshToken: typeof oauth.refreshToken === "string" ? oauth.refreshToken : null,
    expiresAt: typeof oauth.expiresAt === "number" ? oauth.expiresAt : null,
    subscriptionType: typeof oauth.subscriptionType === "string" ? oauth.subscriptionType : null,
    rateLimitTier: typeof oauth.rateLimitTier === "string" ? oauth.rateLimitTier : null,
  };
}

interface RefreshedToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number | null;
}

/**
 * Exchange the refresh token for a fresh access token. The refresh token may be
 * rotated by the server; we keep the returned one (or the old one if unchanged).
 */
async function refreshAnthropicToken(
  http: HttpClient,
  refreshToken: string,
  now: Date,
): Promise<RefreshedToken> {
  const response = await http.post({
    url: REFRESH_URL,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: CLIENT_ID,
      refresh_token: refreshToken,
    }),
  });

  if (response.status !== 200) {
    throw new Error(`anthropic token refresh: HTTP ${response.status}`);
  }

  const parsed = JSON.parse(response.body) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof parsed.access_token !== "string" || parsed.access_token.length === 0) {
    throw new Error("anthropic token refresh: response missing access_token");
  }

  return {
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === "string" ? parsed.refresh_token : refreshToken,
    expiresAt:
      typeof parsed.expires_in === "number" ? now.getTime() + parsed.expires_in * 1000 : null,
  };
}

/** Re-read, merge the fresh tokens into `claudeAiOauth`, and write atomically. */
async function writeBackAnthropicCredentials(
  fs: FileSystem,
  path: string,
  token: RefreshedToken,
): Promise<void> {
  const current = JSON.parse(await fs.readFile(path)) as {
    claudeAiOauth?: Record<string, unknown>;
  };
  const merged = {
    ...current,
    claudeAiOauth: {
      ...current.claudeAiOauth,
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresAt: token.expiresAt,
    },
  };
  await atomicWriteFile(fs, path, JSON.stringify(merged, null, 2));
}

/**
 * Read the Claude credentials, and if the access token is expired, proactively
 * refresh it and write the rotated tokens back to the shared file before
 * returning. A valid token is returned untouched (no refresh, no write). Logs
 * never carry token values.
 */
export async function loadFreshAnthropicCredentials(
  ports: Pick<Ports, "fs" | "http" | "logger">,
  path: string,
  now: Date,
): Promise<AnthropicCredentials> {
  const credentials = await readAnthropicCredentials(ports.fs, path);
  const expiresAtMs = credentials.expiresAt ?? decodeJwtExpMs(credentials.accessToken);
  if (!isExpired(expiresAtMs, now) || !credentials.refreshToken) {
    return credentials;
  }

  ports.logger.info("manabars: anthropic access token expired, refreshing");
  const token = await refreshAnthropicToken(ports.http, credentials.refreshToken, now);
  await writeBackAnthropicCredentials(ports.fs, path, token);

  return {
    ...credentials,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    expiresAt: token.expiresAt,
  };
}

/**
 * Derive the plan name from the credentials — the usage response does not carry
 * it. Capitalize the subscription type and append the tier multiplier when the
 * rate-limit tier encodes one (e.g. "pro" + "…_5x" → "Pro 5x"). Returns `null`
 * when there is no subscription type to name.
 */
export function deriveAnthropicPlan(
  subscriptionType: string | null,
  rateLimitTier: string | null,
): string | null {
  if (!subscriptionType) return null;
  const base = subscriptionType.charAt(0).toUpperCase() + subscriptionType.slice(1).toLowerCase();
  const multiplier = rateLimitTier?.match(/(\d+)x/i)?.[1];
  return multiplier ? `${base} ${multiplier}x` : base;
}
