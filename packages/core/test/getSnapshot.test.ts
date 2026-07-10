import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { CONTRACT_VERSION } from "../src/contract.js";
import { FIXED_NOW, makePorts } from "./fixtures.js";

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
    };
    const manabars = createManabars({
      ports: { ...ports, fs },
      config: { ...config, credentialPaths: { anthropic: "/custom/creds.json" } },
    });

    await manabars.getSnapshot();

    expect(readPaths).toContain("/custom/creds.json");
  });
});
