import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CATALOG,
  DEFAULT_LOCALE,
  MESSAGE_KEYS,
  catalogFor,
  fill,
  presentWidget,
} from "../src/index.js";
import { NOW, percentItem, provider, snapshot, uiConfig } from "./fixtures.js";

/** A snapshot exercising every localizable string the presenter emits. */
function richSnapshot() {
  return snapshot([
    provider({
      provider: "anthropic",
      stale: true,
      error: "network down",
      fetchedAt: "2026-07-09T13:59:48Z", // 12s before NOW
      items: [
        percentItem({
          id: "anthropic:session",
          kind: "session",
          usedPct: 42,
          resetsAt: "2026-07-09T17:12:00Z",
          windowSeconds: 5 * 3600,
        }),
        percentItem({
          id: "anthropic:weekly",
          kind: "weekly",
          usedPct: 30,
          resetsAt: "2026-07-12T00:00:00Z",
          windowSeconds: 7 * 86400,
        }),
        percentItem({ id: "anthropic:uncapped", kind: "session", usedPct: null, status: "ok" }),
      ],
    }),
  ]);
}

describe("presenter i18n — English is the default (#46)", () => {
  it("renders English when no locale is configured", () => {
    // Drop the fixture's explicit `locale: "es"` so the default kicks in.
    const view = presentWidget(richSnapshot(), uiConfig({ locale: undefined }));
    const p = view.popup.providers[0]!;
    expect(view.popup.title).toBe("MANABARS");
    expect(view.popup.refreshLabel).toBe("Refresh all");
    expect(view.popup.prefsLabel).toBe("Preferences");
    expect(view.popup.freshnessText).toBe("upd. 12s ago");
    expect(p.staleText).toBe("· stale data");
    expect(p.bars[0]!.resetText).toBe("Resets in 3h 12m");
    expect(p.bars[0]!.windowHint).toBe("window 5h");
    expect(p.bars[1]!.resetText).toBe("Resets Sun 00:00 · 2d 10h");
    expect(p.bars[2]!.readout).toBe("No limit");
  });

  it("DEFAULT_LOCALE is English", () => {
    expect(DEFAULT_LOCALE).toBe("en");
  });

  it("an unknown locale falls back to English", () => {
    const view = presentWidget(richSnapshot(), uiConfig({ locale: "fr-FR" }));
    expect(view.popup.refreshLabel).toBe("Refresh all");
  });
});

describe("presenter i18n — Spanish reproduces the mockup verbatim (#46)", () => {
  it("renders the exact mockup strings for locale es", () => {
    const view = presentWidget(richSnapshot(), uiConfig({ locale: "es" }));
    const p = view.popup.providers[0]!;
    expect(view.popup.refreshLabel).toBe("Actualizar todo");
    expect(view.popup.prefsLabel).toBe("Preferencias");
    expect(view.popup.freshnessText).toBe("act. hace 12s");
    expect(p.staleText).toBe("· datos viejos");
    expect(p.bars[0]!.resetText).toBe("Reinicia en 3h 12m");
    expect(p.bars[0]!.windowHint).toBe("ventana 5h");
    expect(p.bars[1]!.resetText).toBe("Reinicia dom 00:00 · 2d 10h");
    expect(p.bars[2]!.readout).toBe("Sin límite");
  });

  it("a regional subtag resolves to its primary language (es-AR → es)", () => {
    const view = presentWidget(richSnapshot(), uiConfig({ locale: "es-AR" }));
    expect(view.popup.refreshLabel).toBe("Actualizar todo");
  });
});

describe("message catalog integrity (#46/#47)", () => {
  it("en and es carry the identical key set", () => {
    expect(Object.keys(CATALOG.en).sort()).toEqual(Object.keys(CATALOG.es).sort());
  });

  it("MESSAGE_KEYS is the sorted en key set", () => {
    expect([...MESSAGE_KEYS]).toEqual(Object.keys(CATALOG.en).sort());
  });

  it("messages.keys.json manifest stays in sync with the catalog (cross-platform contract for #47)", () => {
    // The Windows C# live-tick mirror diffs its keys against this committed
    // manifest; if it drifts from the code the key-parity test would silently
    // pass against stale keys, so guard it here.
    const manifestPath = fileURLToPath(new URL("../messages.keys.json", import.meta.url));
    const manifest: string[] = JSON.parse(readFileSync(manifestPath, "utf8"));
    expect(manifest).toEqual([...MESSAGE_KEYS]);
  });

  it("fill substitutes named placeholders and leaves unknowns intact", () => {
    expect(fill("Resets in {rel}", { rel: "3h 12m" })).toBe("Resets in 3h 12m");
    expect(fill("{a} · {b}", { a: 1, b: 2 })).toBe("1 · 2");
    expect(fill("keep {missing}")).toBe("keep {missing}");
  });

  it("catalogFor is case-insensitive on the primary subtag", () => {
    expect(catalogFor("ES")).toBe(CATALOG.es);
    expect(catalogFor("EN-US")).toBe(CATALOG.en);
    expect(catalogFor(undefined)).toBe(CATALOG.en);
  });
});
