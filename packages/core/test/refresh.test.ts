import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import type { Ports } from "../src/ports.js";
import {
  ANTHROPIC_CREDENTIALS_EXPIRED,
  ANTHROPIC_USAGE,
  FIXED_NOW,
  OPENAI_CREDENTIALS_EXPIRED,
  OPENAI_USAGE,
} from "./fixtures.js";

const ANTHROPIC_PATH = "~/.claude/.credentials.json";
const OPENAI_PATH = "~/.codex/auth.json";

const ANTHROPIC_REFRESH = JSON.stringify({
  access_token: "new-anthropic-access",
  refresh_token: "rotated-anthropic-refresh",
  expires_in: 3600,
});
const OPENAI_REFRESH = JSON.stringify({
  access_token: "new-openai-access",
  refresh_token: "rotated-openai-refresh",
  id_token: "new-openai-id",
  expires_in: 3600,
});

interface Harness {
  ports: Ports;
  files: Map<string, string>;
  writes: string[];
  renames: { from: string; to: string }[];
  posts: string[];
  usageAuth: string[];
  logLine: () => string;
}

function harness(seed: Record<string, string>): Harness {
  const files = new Map(Object.entries(seed));
  const writes: string[] = [];
  const renames: { from: string; to: string }[] = [];
  const posts: string[] = [];
  const usageAuth: string[] = [];
  const logs: unknown[] = [];
  const record = (...args: unknown[]) => logs.push(...args);

  const ports: Ports = {
    fs: {
      readFile: async (path) => {
        const content = files.get(path);
        if (content === undefined) throw new Error(`no such file: ${path}`);
        return content;
      },
      writeFile: async (path, data) => {
        writes.push(path);
        files.set(path, data);
      },
      rename: async (from, to) => {
        renames.push({ from, to });
        const content = files.get(from);
        if (content === undefined) throw new Error(`rename source missing: ${from}`);
        files.set(to, content);
        files.delete(from);
      },
    },
    http: {
      get: async (request) => {
        usageAuth.push(request.headers?.Authorization ?? "");
        if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
        if (request.url.includes("chatgpt.com")) return { status: 200, body: OPENAI_USAGE };
        throw new Error(`unexpected get: ${request.url}`);
      },
      post: async (request) => {
        posts.push(request.url);
        if (request.url.includes("platform.claude.com")) return { status: 200, body: ANTHROPIC_REFRESH };
        if (request.url.includes("auth.openai.com")) return { status: 200, body: OPENAI_REFRESH };
        throw new Error(`unexpected post: ${request.url}`);
      },
    },
    clock: { now: () => FIXED_NOW },
    cache: { get: async () => null, set: async () => {} },
    settings: { get: async () => null, set: async () => {} },
    logger: { debug: record, info: record, warn: record, error: record },
  };

  return { ports, files, writes, renames, posts, usageAuth, logLine: () => logs.join(" ") };
}

describe("token refresh + atomic write-back (#6)", () => {
  it("refreshes an expired Claude token and fetches usage with the new one", async () => {
    const h = harness({ [ANTHROPIC_PATH]: ANTHROPIC_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: { providers: ["anthropic"], minIntervalSec: 300 } }).getSnapshot();

    expect(h.posts).toContain("https://platform.claude.com/v1/oauth/token");
    expect(h.usageAuth).toContain("Bearer new-anthropic-access");
  });

  it("writes the refreshed Claude credentials back atomically (temp then rename)", async () => {
    const h = harness({ [ANTHROPIC_PATH]: ANTHROPIC_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: { providers: ["anthropic"], minIntervalSec: 300 } }).getSnapshot();

    // The only durable write goes through a temp sibling then a rename onto the path.
    expect(h.writes).toEqual([`${ANTHROPIC_PATH}.tmp`]);
    expect(h.renames).toEqual([{ from: `${ANTHROPIC_PATH}.tmp`, to: ANTHROPIC_PATH }]);

    const persisted = JSON.parse(h.files.get(ANTHROPIC_PATH)!);
    expect(persisted.claudeAiOauth.accessToken).toBe("new-anthropic-access");
    // Rotated refresh token is persisted, not the old one.
    expect(persisted.claudeAiOauth.refreshToken).toBe("rotated-anthropic-refresh");
    expect(persisted.claudeAiOauth.expiresAt).toBe(FIXED_NOW.getTime() + 3600 * 1000);
    // Non-token fields survive the merge.
    expect(persisted.claudeAiOauth.subscriptionType).toBe("pro");
  });

  it("refreshes and persists a rotated Codex token", async () => {
    const h = harness({ [OPENAI_PATH]: OPENAI_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: { providers: ["openai"], minIntervalSec: 300 } }).getSnapshot();

    expect(h.posts).toContain("https://auth.openai.com/oauth/token");
    expect(h.usageAuth).toContain("Bearer new-openai-access");
    expect(h.renames).toEqual([{ from: `${OPENAI_PATH}.tmp`, to: OPENAI_PATH }]);

    const persisted = JSON.parse(h.files.get(OPENAI_PATH)!);
    expect(persisted.tokens.access_token).toBe("new-openai-access");
    expect(persisted.tokens.refresh_token).toBe("rotated-openai-refresh");
    expect(persisted.tokens.account_id).toBe("acct_fixture_123");
  });

  it("falls back to the access-token JWT exp when the Codex file omits expires_at", async () => {
    // exp = 100 (1970) → expired. No expires_at field in the file.
    const b64 = (globalThis as unknown as { btoa: (input: string) => string }).btoa;
    const jwt = `${b64('{"alg":"none"}')}.${b64('{"exp":100}')}.sig`;
    const h = harness({
      [OPENAI_PATH]: JSON.stringify({
        tokens: { access_token: jwt, refresh_token: "old-openai-refresh-token", account_id: "acct_fixture_123" },
      }),
    });
    await createManabars({ ports: h.ports, config: { providers: ["openai"], minIntervalSec: 300 } }).getSnapshot();

    expect(h.posts).toContain("https://auth.openai.com/oauth/token");
    expect(h.renames).toEqual([{ from: `${OPENAI_PATH}.tmp`, to: OPENAI_PATH }]);
  });

  it("does not refresh or write when the token is valid", async () => {
    const h = harness({ [OPENAI_PATH]: OPENAI_CREDENTIALS_EXPIRED });
    // Overwrite with a valid (future) expiry.
    h.files.set(
      OPENAI_PATH,
      JSON.stringify({ tokens: { access_token: "good", refresh_token: "r", account_id: "a", expires_at: "2100-01-01T00:00:00Z" } }),
    );
    await createManabars({ ports: h.ports, config: { providers: ["openai"], minIntervalSec: 300 } }).getSnapshot();

    expect(h.posts).toEqual([]);
    expect(h.writes).toEqual([]);
    expect(h.renames).toEqual([]);
    expect(h.usageAuth).toContain("Bearer good");
  });

  it("never writes token values to the logs", async () => {
    const h = harness({ [ANTHROPIC_PATH]: ANTHROPIC_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: { providers: ["anthropic"], minIntervalSec: 300 } }).getSnapshot();

    const logged = h.logLine();
    for (const secret of [
      "stale-access-token",
      "old-refresh-token",
      "new-anthropic-access",
      "rotated-anthropic-refresh",
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
