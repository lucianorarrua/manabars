import type { FileSystem } from "../ports.js";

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
