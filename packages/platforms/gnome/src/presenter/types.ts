/**
 * The view-model the presenter produces and the GJS layer renders verbatim.
 * Everything the UI shows is resolved here — no St/Clutter/Cairo code ever
 * decides "what to show", only "how to paint" the fields below. See spec #8 and
 * ADR 0005. This module is the single automated test seam (Vitest).
 */

/** The three severities the mockup's status palette maps to. */
export type Severity = "green" | "orange" | "red";

/** Which top-bar label layout the user picked. */
export type PanelMode = "icon-percent" | "icon-only" | "compact";

/**
 * The top-bar mana orb. It *drains*: the fill is the principal provider's
 * remaining session quota (100 − usedPct), while its color/stroke reflect that
 * provider's *worst* status so a hot non-session window still alerts.
 */
export interface OrbView {
  /** 0–100, remaining session quota; drives the continuous fill. */
  fillPct: number;
  color: Severity;
  strokeColor: Severity;
  /** Remaining %, e.g. "58%". */
  readout: string;
}

/**
 * One mana bar in the popup. Bars *fill with usage* (used%), the opposite idiom
 * to the orb — intentional (spec "coherence C").
 */
export interface BarView {
  id: string;
  label: string;
  /** 0–100 used; `null` for uncapped/balance-only items (no false fill). */
  fillPct: number | null;
  color: Severity;
  /** "42%" for percent items, "$12.5" / "3 / 5" for amount items. */
  readout: string;
  /** "Reinicia en 3h 12m" (short) | "Reinicia dom 00:00 · 4d 9h" (long). */
  resetText: string | null;
  /** "ventana 5h" | "ventana 7d"; `null` when the item has no window. */
  windowHint: string | null;
}

/** One provider as a collapsible accordion row. */
export interface ProviderView {
  id: string;
  name: string;
  /** Stable id the GJS layer maps to an icon/brand color (e.g. "anthropic"). */
  iconId: string;
  /** Collapsed summary: the session % (used), e.g. "42%". */
  summaryReadout: string;
  summaryColor: Severity;
  plan: string | null;
  stale: boolean;
  /** "· datos viejos" when serving cached fallback, else `null`. */
  staleText: string | null;
  /** Non-null only when the provider errored with no cached data. */
  errorText: string | null;
  bars: BarView[];
}

/**
 * The popup body. The chrome labels live here too, so *all* the popup's text is
 * presenter-owned (and localizable in one place) rather than split with the GJS
 * layer that only paints them.
 */
export interface PopupView {
  /** Popup title, "USO DE IA". */
  title: string;
  /** "act. hace 12s", from the oldest provider fetch. */
  freshnessText: string;
  /** "Actualizar todo" action label. */
  refreshLabel: string;
  /** "Preferencias" action label. */
  prefsLabel: string;
  providers: ProviderView[];
}

/** The whole widget: orb + panel label + popup. */
export interface WidgetView {
  orb: OrbView;
  panelText: string;
  popup: PopupView;
}

/** Everything the presenter needs beyond the snapshot itself. */
export interface UiConfig {
  /** Provider id shown in the orb; falls back to the first provider. */
  principalProvider: string;
  panelMode: PanelMode;
  /** Injected so the presenter is pure and deterministic. */
  now: Date;
  /** IANA zone for absolute reset times; defaults to "UTC". */
  timeZone?: string;
  /** BCP-47 locale for weekday names; defaults to "es". */
  locale?: string;
}
