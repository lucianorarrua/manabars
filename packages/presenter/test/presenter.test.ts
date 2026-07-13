import { describe, expect, it } from "vitest";
import { presentWidget } from "../src/index.js";
import {
  NOW,
  amountItem,
  percentItem,
  provider,
  snapshot,
  statusAt,
  uiConfig,
} from "./fixtures.js";

describe("presenter — severity → color at the 70/90 cutoffs (#11)", () => {
  // usedPct → [core status via the real statusForPct(70/90), presented color].
  it.each([
    [0, "ok", "green"],
    [69, "ok", "green"],
    [70, "warn", "orange"],
    [89, "warn", "orange"],
    [90, "exhausted", "red"],
    [100, "exhausted", "red"],
  ] as const)("usedPct %i → %s → %s", (usedPct, expectedStatus, expectedColor) => {
    // The boundary itself is exercised by the core's statusForPct…
    expect(statusAt(usedPct)).toBe(expectedStatus);
    // …and the presenter maps that status to the mockup's severity color.
    const view = presentWidget(
      snapshot([provider({ provider: "anthropic", items: [percentItem({ id: "s", usedPct })] })]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.bars[0]!.color).toBe(expectedColor);
  });
});

describe("presenter — one 'remaining' idiom: bars, orb and summary all drain (#11/#12)", () => {
  const view = presentWidget(
    snapshot([
      provider({
        provider: "anthropic",
        items: [percentItem({ id: "anthropic:session", kind: "session", usedPct: 42 })],
      }),
    ]),
    uiConfig(),
  );

  it("bar drains to what is left (100 − used)", () => {
    expect(view.popup.providers[0]!.bars[0]!.fillPct).toBe(58);
    expect(view.popup.providers[0]!.bars[0]!.readout).toBe("58%");
  });

  it("orb fills + reads remaining (100 − used)", () => {
    expect(view.orb.fillPct).toBe(58);
    expect(view.orb.readout).toBe("58%");
  });

  it("collapsed summary + header orb show the same remaining %, in severity color", () => {
    const p = view.popup.providers[0]!;
    expect(p.summaryReadout).toBe("58%");
    expect(p.summaryColor).toBe("green");
    expect(p.orbFillPct).toBe(58);
    expect(p.orbColor).toBe("green");
  });
});

describe("presenter — orb tracks one window, level+color together (#12)", () => {
  const snap = snapshot([
    provider({
      provider: "anthropic",
      items: [
        percentItem({ id: "anthropic:session", kind: "session", usedPct: 20 }),
        percentItem({ id: "anthropic:weekly", kind: "weekly", usedPct: 95 }),
      ],
    }),
  ]);

  it("default (session): fill + color both from the calm session — no full-but-red", () => {
    const view = presentWidget(snap, uiConfig());
    expect(view.orb.fillPct).toBe(80); // 100 − 20
    expect(view.orb.color).toBe("green");
    expect(view.orb.strokeColor).toBe("green");
  });

  it("orb-window=weekly: fill + color both from the hot weekly", () => {
    const view = presentWidget(snap, uiConfig({ orbWindow: "weekly" }));
    expect(view.orb.fillPct).toBe(5); // 100 − 95
    expect(view.orb.color).toBe("red");
    // the header orb of that provider matches
    expect(view.popup.providers[0]!.orbFillPct).toBe(5);
    expect(view.popup.providers[0]!.orbColor).toBe("red");
    expect(view.popup.providers[0]!.summaryReadout).toBe("5%");
  });
});

describe("presenter — reset text formatting (#11)", () => {
  it("short window → relative only", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          items: [
            percentItem({
              id: "s",
              kind: "session",
              usedPct: 10,
              resetsAt: "2026-07-09T17:12:00Z",
              windowSeconds: 5 * 3600,
            }),
          ],
        }),
      ]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Reinicia en 3h 12m");
  });

  it("long window → absolute weekday + clock + relative", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          items: [
            percentItem({
              id: "w",
              kind: "weekly",
              usedPct: 30,
              resetsAt: "2026-07-12T00:00:00Z",
              windowSeconds: 7 * 86400,
            }),
          ],
        }),
      ]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Reinicia dom 00:00 · 2d 10h");
  });

  it("long window, under an hour left → minutes, not 0h", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          items: [
            percentItem({
              id: "w",
              kind: "weekly",
              usedPct: 75,
              resetsAt: "2026-07-09T14:42:00Z",
              windowSeconds: 7 * 86400,
            }),
          ],
        }),
      ]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Reinicia jue 14:42 · 42m");
  });

  it("no reset instant → null", () => {
    const view = presentWidget(
      snapshot([provider({ provider: "openai", items: [amountItem({ id: "c", limit: 12.5 })] })]),
      uiConfig({ principalProvider: "openai" }),
    );
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBeNull();
  });
});

describe("presenter — window hint (#11)", () => {
  it.each([
    [5 * 3600, "ventana 5h"],
    [7 * 86400, "ventana 7d"],
    [30 * 60, "ventana 30m"],
    [null, null],
  ] as const)("windowSeconds %o → %o", (windowSeconds, expected) => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          items: [percentItem({ id: "s", usedPct: 10, windowSeconds })],
        }),
      ]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.bars[0]!.windowHint).toBe(expected);
  });
});

describe("presenter — percent vs amount readout & uncapped (#11)", () => {
  it("amount with used + limit reads as the remaining quantity pair", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "openai",
          items: [amountItem({ id: "c", used: 12.5, limit: 20, unit: "USD" })],
        }),
      ]),
      uiConfig({ principalProvider: "openai" }),
    );
    const bar = view.popup.providers[0]!.bars[0]!;
    expect(bar.readout).toBe("$7.5 / $20"); // 20 − 12.5 left
    expect(bar.fillPct).toBe(38); // (20 − 12.5) / 20 remaining
  });

  it("balance-only amount reads as a single quantity, no false fill", () => {
    const view = presentWidget(
      snapshot([
        provider({ provider: "openai", items: [amountItem({ id: "c", limit: 12.5, unit: "USD" })] }),
      ]),
      uiConfig({ principalProvider: "openai" }),
    );
    const bar = view.popup.providers[0]!.bars[0]!;
    expect(bar.readout).toBe("$12.5");
    expect(bar.fillPct).toBeNull();
  });

  it("uncapped/unlimited amount is honest — no fill, 'Sin límite'", () => {
    const view = presentWidget(
      snapshot([
        provider({ provider: "openai", items: [amountItem({ id: "c", limit: null, unit: "USD" })] }),
      ]),
      uiConfig({ principalProvider: "openai" }),
    );
    const bar = view.popup.providers[0]!.bars[0]!;
    expect(bar.readout).toBe("Sin límite");
    expect(bar.fillPct).toBeNull();
  });

  it("uncapped percent item has null fill and 'Sin límite'", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          items: [percentItem({ id: "s", usedPct: null, status: "ok" })],
        }),
      ]),
      uiConfig(),
    );
    const bar = view.popup.providers[0]!.bars[0]!;
    expect(bar.fillPct).toBeNull();
    expect(bar.readout).toBe("Sin límite");
  });
});

describe("presenter — freshness, staleness & error (#13)", () => {
  it("freshness reads from the oldest provider fetch", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          fetchedAt: "2026-07-09T13:59:48Z", // 12s ago
          items: [percentItem({ id: "s", usedPct: 10 })],
        }),
        provider({
          provider: "openai",
          fetchedAt: NOW.toISOString(), // now — fresher, so not the oldest
          items: [percentItem({ id: "s2", usedPct: 10 })],
        }),
      ]),
      uiConfig(),
    );
    expect(view.popup.freshnessText).toBe("act. hace 12s");
  });

  it("a stale provider still shows its items, marked stale", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          stale: true,
          error: "network down",
          items: [percentItem({ id: "s", usedPct: 42 })],
        }),
      ]),
      uiConfig(),
    );
    const p = view.popup.providers[0]!;
    expect(p.stale).toBe(true);
    expect(p.staleText).toBe("· datos viejos");
    expect(p.bars).toHaveLength(1);
    expect(p.errorText).toBeNull(); // stale-with-data is not an error
  });

  it("a fresh provider has no stale marker", () => {
    const view = presentWidget(
      snapshot([provider({ provider: "anthropic", items: [percentItem({ id: "s", usedPct: 10 })] })]),
      uiConfig(),
    );
    expect(view.popup.providers[0]!.staleText).toBeNull();
  });

  it("an errored provider with no cache shows an error state, no bars", () => {
    const view = presentWidget(
      snapshot([
        provider({
          provider: "anthropic",
          status: "error",
          error: "No se encontraron credenciales",
          items: [],
        }),
      ]),
      uiConfig(),
    );
    const p = view.popup.providers[0]!;
    expect(p.errorText).toBe("No se encontraron credenciales");
    expect(p.bars).toHaveLength(0);
    expect(p.summaryReadout).toBe("—");
    expect(p.summaryColor).toBe("red");
  });

  it("one broken provider does not blank the healthy one (fail soft)", () => {
    const view = presentWidget(
      snapshot([
        provider({ provider: "anthropic", status: "error", error: "boom", items: [] }),
        provider({
          provider: "openai",
          items: [percentItem({ id: "openai:session", kind: "session", usedPct: 27 })],
        }),
      ]),
      uiConfig({ principalProvider: "openai" }),
    );
    expect(view.popup.providers).toHaveLength(2);
    expect(view.popup.providers[1]!.summaryReadout).toBe("73%"); // 100 − 27 remaining
    expect(view.orb.readout).toBe("73%"); // principal openai, 100 − 27
  });
});

describe("presenter — principal selection & panel modes (#10/#12)", () => {
  const snap = snapshot([
    provider({
      provider: "anthropic",
      items: [
        percentItem({
          id: "anthropic:session",
          kind: "session",
          usedPct: 42,
          resetsAt: "2026-07-09T17:12:00Z",
          windowSeconds: 5 * 3600,
        }),
      ],
    }),
    provider({
      provider: "openai",
      items: [percentItem({ id: "openai:session", kind: "session", usedPct: 20 })],
    }),
  ]);

  it("selects the configured principal provider for the orb", () => {
    expect(presentWidget(snap, uiConfig({ principalProvider: "openai" })).orb.readout).toBe("80%");
    expect(presentWidget(snap, uiConfig({ principalProvider: "anthropic" })).orb.readout).toBe("58%");
  });

  it("falls back to the first provider when the principal is unknown", () => {
    expect(presentWidget(snap, uiConfig({ principalProvider: "ghost" })).orb.readout).toBe("58%");
  });

  it("panel mode: icon+% shows the remaining readout", () => {
    expect(presentWidget(snap, uiConfig({ panelMode: "icon-percent" })).panelText).toBe("58%");
  });

  it("panel mode: icon only shows no text", () => {
    expect(presentWidget(snap, uiConfig({ panelMode: "icon-only" })).panelText).toBe("");
  });

  it("panel mode: compact appends the condensed session reset", () => {
    expect(presentWidget(snap, uiConfig({ panelMode: "compact" })).panelText).toBe("58% · 3h12m");
  });
});

describe("presenter — popup chrome strings are presenter-owned (#11)", () => {
  it("carries the title, action labels and freshness in the view-model", () => {
    const view = presentWidget(
      snapshot([provider({ provider: "anthropic", items: [percentItem({ id: "s", usedPct: 10 })] })]),
      uiConfig(),
    );
    expect(view.popup.title).toBe("MANABARS");
    expect(view.popup.refreshLabel).toBe("Actualizar todo");
    expect(view.popup.prefsLabel).toBe("Preferencias");
  });
});

describe("presenter — content strings honor the locale, English by default (#46)", () => {
  const snap = snapshot([
    provider({
      provider: "anthropic",
      items: [
        percentItem({
          id: "s",
          kind: "session",
          usedPct: 10,
          resetsAt: "2026-07-09T17:12:00Z",
          windowSeconds: 5 * 3600,
        }),
      ],
    }),
  ]);

  it("locale es reproduces the mockup strings exactly", () => {
    const view = presentWidget(snap, uiConfig({ locale: "es" }));
    expect(view.popup.refreshLabel).toBe("Actualizar todo");
    expect(view.popup.prefsLabel).toBe("Preferencias");
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Reinicia en 3h 12m");
    expect(view.popup.providers[0]!.bars[0]!.windowHint).toBe("ventana 5h");
  });

  it("locale en renders the English catalog", () => {
    const view = presentWidget(snap, uiConfig({ locale: "en" }));
    expect(view.popup.refreshLabel).toBe("Refresh all");
    expect(view.popup.prefsLabel).toBe("Preferences");
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Resets in 3h 12m");
    expect(view.popup.providers[0]!.bars[0]!.windowHint).toBe("window 5h");
  });

  it("no locale configured falls back to English (the flipped default)", () => {
    const view = presentWidget(snap, uiConfig({ locale: undefined }));
    expect(view.popup.refreshLabel).toBe("Refresh all");
    expect(view.popup.providers[0]!.bars[0]!.resetText).toBe("Resets in 3h 12m");
  });
});

describe("presenter — empty snapshot is safe", () => {
  it("no providers → neutral orb and empty popup", () => {
    const view = presentWidget(snapshot([]), uiConfig());
    expect(view.orb.readout).toBe("—");
    expect(view.orb.fillPct).toBe(0);
    expect(view.popup.providers).toHaveLength(0);
    expect(view.popup.freshnessText).toBe("act. —");
  });
});
