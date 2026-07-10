import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { makePorts } from "./fixtures.js";

const anthropicConfig = { providers: ["anthropic"], minIntervalSec: 300 };

describe("pace computation (#5)", () => {
  it("marks a Claude window ahead when usage outruns the elapsed clock", async () => {
    // FIXED_NOW = 14:00, session resets 18:00 → 5h window, 4h remaining → ~20%
    // elapsed. usedPct 42 → well above pace → ahead, positive delta.
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: anthropicConfig }).getSnapshot();
    const session = snapshot.providers[0]!.items.find((i) => i.id === "anthropic:session")!;

    expect(session.pace).not.toBeNull();
    expect(session.pace!.state).toBe("ahead");
    expect(session.pace!.deltaPct).toBeGreaterThan(0);
  });

  it("marks a Claude window behind when usage trails the elapsed clock", async () => {
    // weekly resets 2026-07-14 → 7d window, ~37% elapsed; usedPct 18 → behind.
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: anthropicConfig }).getSnapshot();
    const weekly = snapshot.providers[0]!.items.find((i) => i.id === "anthropic:weekly")!;

    expect(weekly.pace!.state).toBe("behind");
    expect(weekly.pace!.deltaPct).toBeLessThan(0);
  });

  it("uses Codex limit_window_seconds, not an inferred duration", async () => {
    // now 14:00, reset 15:00 (1h remaining) with a 2h window → 50% elapsed.
    // used_percent 50 → on-track. Had it inferred a 5h session window it would
    // read ~80% elapsed and land behind, so on-track proves it used the
    // explicit limit_window_seconds.
    const reset = Math.trunc(new Date("2026-07-09T15:00:00Z").getTime() / 1000);
    const body = JSON.stringify({
      plan_type: "plus",
      rate_limit: {
        primary_window: { used_percent: 50, reset_at: reset, limit_window_seconds: 7200 },
      },
    });
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body }),
        post: async () => {
          throw new Error("no refresh expected");
        },
      },
    });
    const snapshot = await createManabars({ ports, config: { providers: ["openai"], minIntervalSec: 300 } }).getSnapshot();
    const session = snapshot.providers[0]!.items.find((i) => i.id === "openai:session")!;

    expect(session.pace!.state).toBe("on-track");
    expect(Math.abs(session.pace!.deltaPct)).toBeLessThanOrEqual(5);
  });

  it("does not attach pace to a non-window amount item (credits)", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: { providers: ["openai"], minIntervalSec: 300 } }).getSnapshot();
    const credits = snapshot.providers[0]!.items.find((i) => i.id === "openai:credits")!;

    expect(credits.pace ?? null).toBeNull();
  });

  it("honors a configurable pace tolerance", async () => {
    // The session delta (~+22) collapses to on-track under a wide tolerance.
    const { ports } = makePorts();
    const snapshot = await createManabars({
      ports,
      config: { ...anthropicConfig, thresholds: { paceTolerancePct: 50 } },
    }).getSnapshot();
    const session = snapshot.providers[0]!.items.find((i) => i.id === "anthropic:session")!;

    expect(session.pace!.state).toBe("on-track");
  });
});
