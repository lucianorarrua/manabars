import type { HttpClient } from "../../ports.js";

/**
 * Undocumented first-party endpoint (ADR 0006). The z.ai GLM Coding Plan usage
 * is exposed at `/api/monitor/usage/quota/limit`; there is no public docs page,
 * so the URL and response shape below are verified against open-source trackers:
 * - guyinwonder168/opencode-glm-quota  (src/api/endpoints.ts)
 * - jukanntenn/glm-plan-usage          (specs/api.md, src/api/types.rs)
 * - melon-hub/zai-usage-tracker
 * The parallel Zhipu (mainland) host is `open.bigmodel.cn`; we target the
 * international z.ai host, which the configured API key authenticates against.
 */
const USAGE_URL = "https://api.z.ai/api/monitor/usage/quota/limit";

/**
 * One quota entry in `data.limits`. Only the fields the parser reads are typed.
 * `type` discriminates token windows (`TOKENS_LIMIT`) from the MCP/tool call
 * quota (`TIME_LIMIT`); `unit` distinguishes the token windows (3 = 5-hour
 * rolling, 6 = weekly). `percentage` is 0–100 (may briefly exceed 100).
 * `nextResetTime` is a millisecond epoch instant.
 */
export interface ZaiQuotaLimit {
  type?: string | null;
  unit?: number | null;
  percentage?: number | null;
  nextResetTime?: number | null;
}

/** The `data` object: the quota windows plus the plan tier (`lite`/`pro`/`max`). */
export interface ZaiQuotaData {
  limits?: ZaiQuotaLimit[];
  level?: string | null;
}

/** The raw quota/limit payload envelope. */
export interface ZaiUsageResponse {
  code?: number;
  msg?: string;
  data?: ZaiQuotaData;
  success?: boolean;
}

/** GET the quota/limit endpoint with the API key as a Bearer token. */
export async function fetchZaiUsage(
  http: HttpClient,
  apiKey: string,
): Promise<ZaiUsageResponse> {
  const response = await http.get({
    url: USAGE_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (response.status !== 200) {
    throw new Error(`zai usage: HTTP ${response.status}`);
  }

  try {
    return JSON.parse(response.body) as ZaiUsageResponse;
  } catch {
    throw new Error("zai usage: response body was not valid JSON");
  }
}
