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
  /** Used later to derive the plan name; not yet consumed by the skeleton. */
  subscriptionType: string | null;
}

interface RawClaudeCredentials {
  claudeAiOauth?: {
    accessToken?: unknown;
    refreshToken?: unknown;
    expiresAt?: unknown;
    subscriptionType?: unknown;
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
  };
}
