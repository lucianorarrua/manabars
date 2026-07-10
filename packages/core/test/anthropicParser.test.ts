import { describe, expect, it } from "vitest";

import { DEFAULT_THRESHOLDS } from "../src/config.js";
import { parseAnthropicUsage } from "../src/vendors/anthropic/parser.js";
import type { AnthropicUsageResponse } from "../src/vendors/anthropic/client.js";
import { FIXED_NOW } from "./fixtures.js";

/**
 * The live `/api/oauth/usage` endpoint moved model-scoped weekly windows into a
 * `limits` array; the legacy `seven_day_<model>` keys are now null. The parser
 * must read the array (so bars like "Weekly · Fable" appear) and still fall back
 * to the legacy top-level windows for older payloads.
 */
describe("anthropic parser — limits array", () => {
  const parse = (raw: AnthropicUsageResponse) =>
    parseAnthropicUsage(raw, DEFAULT_THRESHOLDS, FIXED_NOW);

  it("emits session, weekly-all and a per-model scoped weekly item", () => {
    const items = parse({
      five_hour: { utilization: 32, resets_at: "2026-07-09T18:00:00Z" },
      seven_day: { utilization: 21, resets_at: "2026-07-14T00:00:00Z" },
      seven_day_sonnet: undefined,
      limits: [
        { kind: "session", group: "session", percent: 32, resets_at: "2026-07-09T18:00:00Z", scope: null },
        { kind: "weekly_all", group: "weekly", percent: 21, resets_at: "2026-07-14T00:00:00Z", scope: null },
        {
          kind: "weekly_scoped",
          group: "weekly",
          percent: 2,
          resets_at: "2026-07-14T00:00:00Z",
          scope: { model: { id: null, display_name: "Fable" } },
        },
      ],
    });

    const byId = new Map(items.map((i) => [i.id, i]));
    expect(byId.get("anthropic:session")?.usedPct).toBe(32);
    expect(byId.get("anthropic:session")?.windowSeconds).toBe(5 * 60 * 60);
    expect(byId.get("anthropic:weekly")?.usedPct).toBe(21);

    const fable = byId.get("anthropic:weekly:fable");
    expect(fable).toBeDefined();
    expect(fable?.label).toBe("Weekly · Fable");
    expect(fable?.model).toBe("Fable");
    expect(fable?.usedPct).toBe(2);
    expect(fable?.windowSeconds).toBe(7 * 24 * 60 * 60);
  });

  it("falls back to the legacy top-level windows when no limits array is present", () => {
    const items = parse({
      five_hour: { utilization: 42, resets_at: "2026-07-09T18:00:00Z" },
      seven_day: { utilization: 18, resets_at: "2026-07-14T00:00:00Z" },
      seven_day_sonnet: { utilization: 23, resets_at: "2026-07-14T00:00:00Z" },
    });

    const ids = items.map((i) => i.id);
    expect(ids).toContain("anthropic:session");
    expect(ids).toContain("anthropic:weekly");
    expect(ids).toContain("anthropic:weekly:sonnet");
  });
});
