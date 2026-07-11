import type { FileSystem, HttpClient } from "../../ports.js";

/**
 * Undocumented first-party endpoint (ADR 0006). GitHub's own IDE/CLI clients
 * read a user's Copilot entitlement and quota here; it is the same endpoint the
 * VS Code Copilot status bar and third-party trackers use. Verified against
 * open-source trackers and community reports:
 *  - https://github.com/BerriAI/litellm/issues/18242 (quota_snapshots shape)
 *  - https://github.com/orgs/community/discussions/157693 (premium requests usage)
 *  - https://github.com/zed-industries/zed/discussions/44499 (VS Code parity)
 *
 * Unlike the Copilot chat/completions API — which requires exchanging the stored
 * GitHub OAuth token for a short-lived Copilot bearer via
 * `POST https://api.github.com/copilot_internal/v2/token` — this read-only
 * entitlement endpoint on `api.github.com` accepts the stored OAuth token
 * directly (`Authorization: token <oauth_token>`), so no exchange is needed.
 */
const USAGE_URL = "https://api.github.com/copilot_internal/user";

/**
 * One quota bucket from `quota_snapshots`. `entitlement` is the monthly included
 * allotment, `remaining` what is left; `unlimited` marks an uncapped dimension.
 * Only the fields the parser reads are typed (ADR 0006: type what you read).
 */
export interface CopilotQuotaSnapshot {
  entitlement?: number | null;
  remaining?: number | null;
  unlimited?: boolean | null;
  percent_remaining?: number | null;
}

/**
 * The raw `copilot_internal/user` payload. `quota_snapshots` keys the buckets by
 * quota id (e.g. `premium_interactions`, `chat`, `completions`);
 * `quota_reset_date` is the monthly reset (a "YYYY-MM-DD" date); `copilot_plan`
 * / `access_type_sku` name the plan.
 */
export interface CopilotUserResponse {
  copilot_plan?: string | null;
  access_type_sku?: string | null;
  quota_reset_date?: string | null;
  quota_snapshots?: Record<string, CopilotQuotaSnapshot> | null;
}

/**
 * Read the GitHub OAuth token written by the official Copilot sign-in (device
 * flow) to `~/.config/github-copilot/apps.json`. That file is a map keyed by
 * `"<host>:<app-id>"` (e.g. `"github.com:Iv1.b507a08c87ecfe98"`) whose values
 * carry an `oauth_token`. We take the first `github.com` entry that has one.
 * Sources:
 *  - https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli
 *  - https://github.com/orgs/community/discussions/162457 (apps.json shape)
 *
 * Throws a clear error when the file is missing/unreadable, is not valid JSON,
 * or carries no usable token — each becomes the provider-level error upstream.
 */
export async function readCopilotToken(fs: FileSystem, path: string): Promise<string> {
  let body: string;
  try {
    body = await fs.readFile(path);
  } catch {
    throw new Error("copilot credentials: file missing or unreadable");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("copilot credentials: file was not valid JSON");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("copilot credentials: no GitHub OAuth token found");
  }

  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!key.includes("github.com")) continue;
    if (value && typeof value === "object") {
      const token = (value as { oauth_token?: unknown }).oauth_token;
      if (typeof token === "string" && token.length > 0) return token;
    }
  }

  throw new Error("copilot credentials: no GitHub OAuth token found");
}

/** GET the entitlement/quota endpoint with the stored OAuth token. */
export async function fetchCopilotUsage(
  http: HttpClient,
  oauthToken: string,
): Promise<CopilotUserResponse> {
  const response = await http.get({
    url: USAGE_URL,
    headers: {
      Authorization: `token ${oauthToken}`,
      Accept: "application/json",
      "User-Agent": "GitHubCopilot",
      "Editor-Version": "vscode/1.0.0",
    },
  });

  if (response.status !== 200) {
    throw new Error(`copilot usage: HTTP ${response.status}`);
  }

  try {
    return JSON.parse(response.body) as CopilotUserResponse;
  } catch {
    throw new Error("copilot usage: response body was not valid JSON");
  }
}
