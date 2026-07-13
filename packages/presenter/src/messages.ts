/**
 * The presenter's typed message catalog. Every user-facing literal the presenter
 * emits lives here, keyed by a stable slug, so `format.ts`/`presenter.ts` never
 * hardcode a display string. Entries are plain template strings with `{name}`
 * placeholders filled by {@link fill} — deliberately a lightweight typed record,
 * not an i18n framework (spec #46). Interpolation of numbers, units and `Intl`
 * weekday/clock formatting stays in `format.ts` and remains locale-aware.
 *
 * The `es` catalog reproduces `design/mockup.html` verbatim (AGENTS.md fidelity
 * rule); `en` is the default. The key set is mirrored one-to-one by the Windows
 * C# live-tick catalog and guarded by a key-parity test (spec #47), so the
 * exported {@link MESSAGE_KEYS} is the contract both sides share.
 */

/** The locales the catalog ships. English is the default (spec #46). */
export type Locale = "en" | "es";

/** The default locale when none is configured — English (spec #46). */
export const DEFAULT_LOCALE: Locale = "en";

/**
 * The strings the presenter renders. Placeholders (`{rel}`, `{weekday}`,
 * `{clock}`, `{age}`, `{len}`) are substituted by {@link fill}; everything else
 * is literal and translatable.
 */
export interface Messages {
  /** Short-window reset line, relative only. `{rel}` = "3h 12m". */
  resetIn: string;
  /** Long-window reset line, absolute + relative. `{weekday}` `{clock}` `{rel}`. */
  resetAt: string;
  /** Per-bar window hint. `{len}` = "5h" / "7d" / "30m". */
  windowHint: string;
  /** Freshness line from the oldest fetch. `{age}` = "12s" / "5m". */
  freshnessAgo: string;
  /** Freshness line when no fetch instant is known. */
  freshnessNone: string;
  /** Readout for an uncapped / unlimited item — shown instead of a fake full bar. */
  unlimited: string;
  /** Popup title (brand name — identical across locales). */
  title: string;
  /** "Refresh all" action label. */
  refresh: string;
  /** "Preferences" action label. */
  prefs: string;
  /** Suffix marking a provider served from stale cache. */
  stale: string;
  /** Fallback error text when an errored provider carries no message. */
  errorFallback: string;
}

/**
 * The catalog. `es` MUST match the mockup strings verbatim (fidelity rule); do
 * not "improve" them. `en` is the default the UI renders with no locale set.
 */
export const CATALOG: Record<Locale, Messages> = {
  en: {
    resetIn: "Resets in {rel}",
    resetAt: "Resets {weekday} {clock} · {rel}",
    windowHint: "window {len}",
    freshnessAgo: "upd. {age} ago",
    freshnessNone: "upd. —",
    unlimited: "No limit",
    title: "MANABARS",
    refresh: "Refresh all",
    prefs: "Preferences",
    stale: "· stale data",
    errorFallback: "Error",
  },
  es: {
    resetIn: "Reinicia en {rel}",
    resetAt: "Reinicia {weekday} {clock} · {rel}",
    windowHint: "ventana {len}",
    freshnessAgo: "act. hace {age}",
    freshnessNone: "act. —",
    unlimited: "Sin límite",
    title: "MANABARS",
    refresh: "Actualizar todo",
    prefs: "Preferencias",
    stale: "· datos viejos",
    errorFallback: "Error",
  },
};

/**
 * The stable, sorted set of catalog keys — the cross-platform contract the
 * Windows C# mirror is diffed against (spec #47). Derived from `en` so it can
 * never silently disagree with the shipped catalog.
 */
export const MESSAGE_KEYS: readonly (keyof Messages)[] = Object.keys(CATALOG.en).sort() as (keyof Messages)[];

/** Resolve the catalog for a BCP-47 locale, falling back to the default. */
export function catalogFor(locale: string | undefined): Messages {
  if (!locale) return CATALOG[DEFAULT_LOCALE];
  // Match on the primary subtag ("es-AR" → "es"); unknown languages fall back.
  const primary = locale.toLowerCase().split("-")[0];
  if (primary === "es") return CATALOG.es;
  if (primary === "en") return CATALOG.en;
  return CATALOG[DEFAULT_LOCALE];
}

/** Substitute `{name}` placeholders in a template from `vars`. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in vars ? String(vars[name]) : `{${name}}`,
  );
}
