import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { CONTRACT_VERSION } from "../src/contract.js";
import { ANTHROPIC_USAGE_HIGH, FIXED_NOW, makePorts } from "./fixtures.js";

describe("getSnapshot — walking skeleton (Claude session bar)", () => {
  const config = { providers: ["anthropic"], minIntervalSec: 300 };

  it("returns a versioned, timestamped snapshot", async () => {
    const { ports } = makePorts();
    const manabars = createManabars({ ports, config });

    const snapshot = await manabars.getSnapshot();

    expect(snapshot.version).toBe(CONTRACT_VERSION);
    expect(snapshot.generatedAt).toBe(FIXED_NOW.toISOString());
    expect(snapshot.providers).toHaveLength(1);
  });

  it("produces an anthropic provider with a session bar from five_hour", async () => {
    const { ports } = makePorts();
    const manabars = createManabars({ ports, config });

    const snapshot = await manabars.getSnapshot();
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic");

    expect(anthropic).toBeDefined();
    expect(anthropic!.label).toBe("Claude");
    expect(anthropic!.stale).toBe(false);
    expect(anthropic!.fetchedAt).toBe(FIXED_NOW.toISOString());
    expect(anthropic!.status).toBe("ok");

    const session = anthropic!.items.find((i) => i.kind === "session");
    expect(session).toBeDefined();
    expect(session!.id).toBe("anthropic:session");
    expect(session!.display).toBe("percent");
    expect(session!.usedPct).toBe(42);
    expect(session!.resetsAt).toBe("2026-07-09T18:00:00Z");
    expect(session!.status).toBe("ok");
  });

  it("calls the usage endpoint with the Bearer token from the credentials file", async () => {
    const { ports, httpLog } = makePorts();
    const manabars = createManabars({ ports, config });

    await manabars.getSnapshot();

    expect(httpLog.requests).toHaveLength(1);
    const [req] = httpLog.requests;
    expect(req!.url).toBe("https://api.anthropic.com/api/oauth/usage");
    expect(req!.headers?.Authorization).toBe("Bearer fixture-access-token");
    expect(req!.headers?.["anthropic-beta"]).toBe("oauth-2025-04-20");
  });

  it("reads the credential path override from config", async () => {
    const readPaths: string[] = [];
    const { ports } = makePorts();
    const fs = {
      readFile: async (path: string) => {
        readPaths.push(path);
        return (await import("./fixtures.js")).ANTHROPIC_CREDENTIALS;
      },
      writeFile: ports.fs.writeFile,
      rename: ports.fs.rename,
    };
    const manabars = createManabars({
      ports: { ...ports, fs },
      config: { ...config, credentialPaths: { anthropic: "/custom/creds.json" } },
    });

    await manabars.getSnapshot();

    expect(readPaths).toContain("/custom/creds.json");
  });
});

describe("anthropic provider complete (#3)", () => {
  const config = { providers: ["anthropic"], minIntervalSec: 300 };

  it("emits session, weekly, and a per-model sonnet weekly item", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;

    const byId = new Map(anthropic.items.map((i) => [i.id, i]));

    const weekly = byId.get("anthropic:weekly");
    expect(weekly).toMatchObject({ kind: "weekly", model: null, usedPct: 18 });
    expect(weekly!.resetsAt).toBe("2026-07-14T00:00:00Z");

    const sonnet = byId.get("anthropic:weekly:sonnet");
    expect(sonnet).toMatchObject({ kind: "weekly", usedPct: 23 });
    expect(sonnet!.model).toBe("claude-sonnet-4-5");
    // The per-model item is distinct from the aggregate weekly item.
    expect(sonnet!.id).not.toBe(weekly!.id);
  });

  it("surfaces windowSeconds inferred per window (#9)", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const byId = new Map(
      snapshot.providers.find((p) => p.provider === "anthropic")!.items.map((i) => [i.id, i]),
    );

    // five_hour → 5h; seven_day and its per-model split → 7d.
    expect(byId.get("anthropic:session")!.windowSeconds).toBe(5 * 60 * 60);
    expect(byId.get("anthropic:weekly")!.windowSeconds).toBe(7 * 24 * 60 * 60);
    expect(byId.get("anthropic:weekly:sonnet")!.windowSeconds).toBe(7 * 24 * 60 * 60);
  });

  it("derives the plan name from subscriptionType + rateLimitTier", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;

    expect(anthropic.plan).toBe("Pro 5x");
  });

  it("rolls provider status up to the worst item", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body: ANTHROPIC_USAGE_HIGH }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;

    expect(anthropic.items.find((i) => i.id === "anthropic:session")!.status).toBe("exhausted");
    expect(anthropic.items.find((i) => i.id === "anthropic:weekly")!.status).toBe("warn");
    // Worst item is exhausted → provider is exhausted.
    expect(anthropic.status).toBe("exhausted");
  });
});
