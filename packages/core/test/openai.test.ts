import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { OPENAI_RESET_UNIX, OPENAI_USAGE_UNLIMITED, makePorts } from "./fixtures.js";

const bothConfig = { providers: ["anthropic", "openai"], minIntervalSec: 300 };

describe("codex/openai provider complete (#4)", () => {
  it("carries both providers in one snapshot", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: bothConfig }).getSnapshot();

    expect(snapshot.providers.map((p) => p.provider).sort()).toEqual(["anthropic", "openai"]);
    const openai = snapshot.providers.find((p) => p.provider === "openai")!;
    expect(openai.label).toBe("Codex");
    expect(openai.plan).toBe("ChatGPT Plus");
  });

  it("emits session, weekly, a code-review scoped item, and credits", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: bothConfig }).getSnapshot();
    const openai = snapshot.providers.find((p) => p.provider === "openai")!;
    const byId = new Map(openai.items.map((i) => [i.id, i]));

    const session = byId.get("openai:session")!;
    expect(session).toMatchObject({ kind: "session", display: "percent", usedPct: 55 });
    expect(session.resetsAt).toBe(new Date(OPENAI_RESET_UNIX * 1000).toISOString());

    expect(byId.get("openai:weekly")).toMatchObject({ kind: "weekly", usedPct: 30 });

    const codeReview = byId.get("openai:code-review")!;
    expect(codeReview.scope).toBe("code-review");
    expect(codeReview.usedPct).toBe(12);

    // windowSeconds comes straight from limit_window_seconds (#9).
    expect(session.windowSeconds).toBe(18000);
    expect(byId.get("openai:weekly")!.windowSeconds).toBe(604800);
    expect(codeReview.windowSeconds).toBe(604800);

    const credits = byId.get("openai:credits")!;
    expect(credits.display).toBe("amount");
    expect(credits.unit).toBe("USD");
    // Credits have no resetting window.
    expect(credits.windowSeconds).toBeNull();
    // Codex reports a spendable balance (no consumed/cap split): it lands in
    // `limit`, never `used`, and there is no percentage.
    expect(credits.limit).toBe(12.5);
    expect(credits.used).toBeNull();
    expect(credits.usedPct).toBeNull();
  });

  it("represents unlimited credits with usedPct null (no false percentage)", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("chatgpt.com")) {
            return { status: 200, body: OPENAI_USAGE_UNLIMITED };
          }
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: { ...bothConfig, providers: ["openai"] } }).getSnapshot();
    const openai = snapshot.providers.find((p) => p.provider === "openai")!;
    const credits = openai.items.find((i) => i.id === "openai:credits")!;

    expect(credits.usedPct).toBeNull();
    expect(credits.limit).toBeNull();
  });

  it("sends the codex headers (Bearer + account id + user-agent)", async () => {
    const { ports, httpLog } = makePorts();
    await createManabars({ ports, config: { ...bothConfig, providers: ["openai"] } }).getSnapshot();

    const req = httpLog.requests.find((r) => r.url.includes("chatgpt.com"))!;
    expect(req.url).toBe("https://chatgpt.com/backend-api/wham/usage");
    expect(req.headers?.Authorization).toBe("Bearer fixture-openai-access-token");
    expect(req.headers?.["ChatGPT-Account-Id"]).toBe("acct_fixture_123");
    expect(req.headers?.["User-Agent"]).toBe("codex-cli");
  });
});
