import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { resolveThresholds } from "../src/config.js";
import { parseOpenRouterCredits } from "../src/vendors/openrouter/parser.js";
import type { OpenRouterKeyResponse } from "../src/vendors/openrouter/client.js";
import { OPENROUTER_KEY_UNCAPPED, makePorts } from "./fixtures.js";

const config = {
  providers: ["anthropic", "openrouter"],
  apiKeys: { openrouter: "fixture-openrouter-key" },
  minIntervalSec: 300,
};

describe("openrouter provider (#20)", () => {
  it("carries openrouter alongside anthropic, with no plan", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();

    expect(snapshot.providers.map((p) => p.provider).sort()).toEqual(["anthropic", "openrouter"]);
    const openrouter = snapshot.providers.find((p) => p.provider === "openrouter")!;
    expect(openrouter.label).toBe("OpenRouter");
    // OpenRouter has no plan concept.
    expect(openrouter.plan).toBeNull();
    expect(openrouter.error).toBeNull();
  });

  it("emits a capped credits amount item (used/limit/unit USD + usedPct + status)", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config }).getSnapshot();
    const openrouter = snapshot.providers.find((p) => p.provider === "openrouter")!;
    const credits = openrouter.items.find((i) => i.id === "openrouter:credits")!;

    expect(credits).toMatchObject({
      kind: "credits",
      display: "amount",
      unit: "USD",
      used: 25,
      limit: 100,
      usedPct: 25,
      status: "ok",
    });
    // Credits are a spendable balance, not a resetting window.
    expect(credits.resetsAt).toBeNull();
    expect(credits.windowSeconds).toBeNull();
  });

  it("sends the Authorization Bearer header with the configured key", async () => {
    const { ports, httpLog } = makePorts();
    await createManabars({ ports, config: { ...config, providers: ["openrouter"] } }).getSnapshot();

    const req = httpLog.requests.find((r) => r.url.includes("openrouter.ai"))!;
    expect(req.url).toBe("https://openrouter.ai/api/v1/auth/key");
    expect(req.headers?.Authorization).toBe("Bearer fixture-openrouter-key");
  });

  it("represents an uncapped key with usedPct null / limit null", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body: OPENROUTER_KEY_UNCAPPED }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({
      ports,
      config: { ...config, providers: ["openrouter"] },
    }).getSnapshot();
    const credits = snapshot.providers[0]!.items.find((i) => i.id === "openrouter:credits")!;

    expect(credits.used).toBe(42.5);
    expect(credits.limit).toBeNull();
    expect(credits.usedPct).toBeNull();
    expect(credits.status).toBe("ok");
  });

  it("degrades to an error provider when the API key is missing, snapshot intact", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({
      ports,
      // No apiKeys → builder throws "openrouter: no API key configured".
      config: { providers: ["anthropic", "openrouter"], minIntervalSec: 300 },
    }).getSnapshot();

    const openrouter = snapshot.providers.find((p) => p.provider === "openrouter")!;
    expect(openrouter.status).toBe("error");
    expect(openrouter.error).toContain("no API key configured");
    expect(openrouter.items).toEqual([]);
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
      config: { ...config, providers: ["openrouter"] },
    }).getSnapshot();

    const openrouter = snapshot.providers[0]!;
    expect(openrouter.status).toBe("error");
    expect(openrouter.error).toContain("HTTP 401");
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
      config: { ...config, providers: ["openrouter"] },
    }).getSnapshot();

    const openrouter = snapshot.providers[0]!;
    expect(openrouter.status).toBe("error");
    expect(openrouter.error).toContain("not valid JSON");
  });

  it("parser derives status from thresholds when the key is capped (warn band)", () => {
    const raw: OpenRouterKeyResponse = { data: { usage: 90, limit: 100 } };
    const [item] = parseOpenRouterCredits(raw, resolveThresholds());
    if (!item) throw new Error("expected a credits item");

    expect(item.usedPct).toBe(90);
    // Default thresholds: warn at 80%.
    expect(item.status).toBe("warn");
    expect(item.limit).toBe(100);
    expect(item.unit).toBe("USD");
  });
});
