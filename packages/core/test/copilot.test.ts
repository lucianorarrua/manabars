import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import {
  ANTHROPIC_CREDENTIALS,
  COPILOT_CREDENTIALS,
  COPILOT_USAGE,
  COPILOT_USAGE_UNLIMITED,
  makePorts,
} from "./fixtures.js";

const bothConfig = { providers: ["anthropic", "copilot"], minIntervalSec: 300 };
const onlyCopilot = { providers: ["copilot"], minIntervalSec: 300 };

describe("copilot provider (#18)", () => {
  it("carries copilot alongside a sibling provider, plan populated", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: bothConfig }).getSnapshot();

    expect(snapshot.providers.map((p) => p.provider).sort()).toEqual(["anthropic", "copilot"]);
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;
    expect(copilot.label).toBe("Copilot");
    expect(copilot.plan).toBe("Pro");
    expect(copilot.error).toBeNull();
  });

  it("emits the premium-requests pool as a capped amount item with reset + status", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: onlyCopilot }).getSnapshot();
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;
    const premium = copilot.items.find((i) => i.id === "copilot:premium-requests")!;

    expect(premium.display).toBe("amount");
    expect(premium.unit).toBe("requests");
    // 300 included, 75 remaining → 225 used, 75%.
    expect(premium.used).toBe(225);
    expect(premium.limit).toBe(300);
    expect(premium.usedPct).toBe(75);
    expect(premium.status).toBe("ok");
    // Monthly reset date → UTC midnight ISO; no fixed rolling window.
    expect(premium.resetsAt).toBe("2026-08-01T00:00:00.000Z");
    expect(premium.windowSeconds).toBeNull();
  });

  it("represents an uncapped dimension honestly (usedPct/limit null, no fake bar)", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: onlyCopilot }).getSnapshot();
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;
    const completions = copilot.items.find((i) => i.id === "copilot:completions")!;

    expect(completions.display).toBe("amount");
    expect(completions.usedPct).toBeNull();
    expect(completions.limit).toBeNull();
    expect(completions.used).toBeNull();
    expect(completions.status).toBe("ok");
  });

  it("handles an unlimited premium pool as uncapped", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("copilot_internal")) {
            return { status: 200, body: COPILOT_USAGE_UNLIMITED };
          }
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: onlyCopilot }).getSnapshot();
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;
    const premium = copilot.items.find((i) => i.id === "copilot:premium-requests")!;

    expect(copilot.plan).toBe("Business");
    expect(premium.usedPct).toBeNull();
    expect(premium.limit).toBeNull();
  });

  it("sends the stored OAuth token as `Authorization: token …`", async () => {
    const { ports, httpLog } = makePorts();
    await createManabars({ ports, config: onlyCopilot }).getSnapshot();

    const req = httpLog.requests.find((r) => r.url.includes("copilot_internal"))!;
    expect(req.url).toBe("https://api.github.com/copilot_internal/user");
    expect(req.headers?.Authorization).toBe("token gho_fixture_copilot_token");
  });

  it("degrades to a provider error when credentials are missing (snapshot intact)", async () => {
    const { ports } = makePorts({
      fs: {
        readFile: async (path: string) => {
          if (path.includes(".claude")) return ANTHROPIC_CREDENTIALS;
          throw new Error("ENOENT");
        },
        writeFile: async () => {
          throw new Error("no write expected");
        },
        rename: async () => {
          throw new Error("no rename expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: bothConfig }).getSnapshot();

    // Sibling stays healthy; copilot degrades softly.
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;
    expect(anthropic.status).not.toBe("error");
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;
    expect(copilot.status).toBe("error");
    expect(copilot.items).toEqual([]);
    expect(copilot.error).toContain("copilot credentials");
  });

  it("degrades to a provider error on HTTP non-200", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("copilot_internal")) return { status: 401, body: "" };
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: onlyCopilot }).getSnapshot();
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;

    expect(copilot.status).toBe("error");
    expect(copilot.error).toBe("copilot usage: HTTP 401");
  });

  it("degrades to a provider error on malformed JSON", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("copilot_internal")) return { status: 200, body: "not json{" };
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: onlyCopilot }).getSnapshot();
    const copilot = snapshot.providers.find((p) => p.provider === "copilot")!;

    expect(copilot.status).toBe("error");
    expect(copilot.error).toBe("copilot usage: response body was not valid JSON");
  });

  it("uses the fixture credential shape (github.com entry → oauth_token)", () => {
    const parsed = JSON.parse(COPILOT_CREDENTIALS) as Record<string, { oauth_token: string }>;
    const entry = Object.entries(parsed).find(([k]) => k.includes("github.com"))!;
    expect(entry[1].oauth_token).toBe("gho_fixture_copilot_token");
  });
});
