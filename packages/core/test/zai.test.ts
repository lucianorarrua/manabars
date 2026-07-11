import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { resolveThresholds } from "../src/config.js";
import { parseZaiUsage } from "../src/vendors/zai/parser.js";
import type { ZaiUsageResponse } from "../src/vendors/zai/client.js";
import { FIXED_NOW, ZAI_USAGE_HIGH, makePorts } from "./fixtures.js";

const config = {
  providers: ["anthropic", "zai"],
  apiKeys: { zai: "fixture-zai-key" },
  minIntervalSec: 300,
};

describe("zai provider (#21)", () => {
  it("carries zai alongside anthropic, with the plan tier populated", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();

    expect(snapshot.providers.map((p) => p.provider).sort()).toEqual(["anthropic", "zai"]);
    const zai = snapshot.providers.find((p) => p.provider === "zai")!;
    expect(zai.label).toBe("z.ai");
    // `level: "pro"` in the fixture → "Pro".
    expect(zai.plan).toBe("Pro");
    expect(zai.error).toBeNull();
  });

  it("normalizes the token windows with usedPct/resetsAt/windowSeconds + pace + stable ids", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const zai = snapshot.providers.find((p) => p.provider === "zai")!;

    expect(zai.items.map((i) => i.id)).toEqual(["zai:5h", "zai:weekly"]);

    const session = zai.items.find((i) => i.id === "zai:5h")!;
    expect(session).toMatchObject({
      kind: "session",
      display: "percent",
      usedPct: 44,
      windowSeconds: 5 * 60 * 60,
    });
    expect(session.resetsAt).toBe("2026-07-09T18:00:00.000Z");
    // The core computed a pace against the fixed clock.
    expect(session.pace).not.toBeNull();
    expect(session.pace!.state).toBeDefined();

    const weekly = zai.items.find((i) => i.id === "zai:weekly")!;
    expect(weekly).toMatchObject({
      kind: "weekly",
      usedPct: 24,
      windowSeconds: 7 * 24 * 60 * 60,
    });
    expect(weekly.resetsAt).toBe("2026-07-14T00:00:00.000Z");
    expect(weekly.pace).not.toBeNull();
  });

  it("sends the Authorization Bearer header with the configured key", async () => {
    const { ports, httpLog } = makePorts();
    await createManabars({ ports, config: { ...config, providers: ["zai"] } }).getSnapshot();

    const req = httpLog.requests.find((r) => r.url.includes("z.ai"))!;
    expect(req.url).toBe("https://api.z.ai/api/monitor/usage/quota/limit");
    expect(req.headers?.Authorization).toBe("Bearer fixture-zai-key");
  });

  it("rolls up to exhausted when the 5-hour window is full", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body: ZAI_USAGE_HIGH }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({
      ports,
      config: { ...config, providers: ["zai"] },
    }).getSnapshot();
    const zai = snapshot.providers[0]!;

    expect(zai.plan).toBe("Max");
    expect(zai.status).toBe("exhausted");
    expect(zai.items.find((i) => i.id === "zai:5h")!.status).toBe("exhausted");
    expect(zai.items.find((i) => i.id === "zai:weekly")!.status).toBe("warn");
  });

  it("degrades to an error provider when the API key is missing, snapshot intact", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({
      ports,
      // No apiKeys → builder throws "zai: no API key configured".
      config: { providers: ["anthropic", "zai"], minIntervalSec: 300 },
    }).getSnapshot();

    const zai = snapshot.providers.find((p) => p.provider === "zai")!;
    expect(zai.status).toBe("error");
    expect(zai.error).toContain("no API key configured");
    expect(zai.items).toEqual([]);
    // The other provider is untouched.
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;
    expect(anthropic.status).not.toBe("error");
    expect(anthropic.items.length).toBeGreaterThan(0);
  });

  it("degrades to an error provider on HTTP non-200", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 401, body: "unauthorized" }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({
      ports,
      config: { ...config, providers: ["zai"] },
    }).getSnapshot();

    const zai = snapshot.providers[0]!;
    expect(zai.status).toBe("error");
    expect(zai.error).toContain("HTTP 401");
  });

  it("degrades to an error provider on malformed JSON", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body: "not json {" }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({
      ports,
      config: { ...config, providers: ["zai"] },
    }).getSnapshot();

    const zai = snapshot.providers[0]!;
    expect(zai.status).toBe("error");
    expect(zai.error).toContain("not valid JSON");
  });

  it("parser skips windows the payload omits and derives status from thresholds", () => {
    const raw: ZaiUsageResponse = {
      data: {
        // Only the 5-hour window is reported, in the warn band.
        limits: [{ type: "TOKENS_LIMIT", unit: 3, percentage: 90, nextResetTime: 1783620000000 }],
        level: "lite",
      },
    };
    const items = parseZaiUsage(raw, resolveThresholds(), FIXED_NOW);

    expect(items.map((i) => i.id)).toEqual(["zai:5h"]);
    const [item] = items;
    if (!item) throw new Error("expected a 5h item");
    expect(item.usedPct).toBe(90);
    // Default thresholds: warn at 80%.
    expect(item.status).toBe("warn");
  });
});
