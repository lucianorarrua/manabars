import type { FileSystem } from "../ports.js";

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
