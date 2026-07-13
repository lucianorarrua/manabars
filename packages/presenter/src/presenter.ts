/**
 * The pure presenter: `(UsageSnapshot, UiConfig)` → a fully resolved
 * `WidgetView` the GJS layer paints verbatim. This is where *all* UI logic
 * lives — severity→color, the "remaining" idiom (orb, bars and summary all show
 * what is left), the orb's tracked window, reset/window formatting, freshness,
 * panel modes — so it is testable without a running GNOME Shell (spec #8, ADR 0005).
 */

import type { ProviderUsage, UsageItem, UsageSnapshot } from "@manabars/core";
import {
  clampPct,
  formatHoursMinutesCompact,
  freshnessText,
  remainingAmountReadout,
  resetText,
  severityFromStatus,
  windowHint,
} from "./format.js";
import { DEFAULT_LOCALE, type Messages, catalogFor } from "./messages.js";
import type {
  BarView,
  OrbView,
  OrbWindow,
  PopupView,
  ProviderView,
  UiConfig,
  WidgetView,
} from "./types.js";

const DEFAULT_TIME_ZONE = "UTC";

export function presentWidget(snapshot: UsageSnapshot, config: UiConfig): WidgetView {
  const timeZone = config.timeZone ?? DEFAULT_TIME_ZONE;
  // `catalogFor` applies the English default when no locale is configured (#46).
  const messages = catalogFor(config.locale);
  const locale = config.locale ?? DEFAULT_LOCALE;
  const ctx = { now: config.now, timeZone, locale, messages };

  const providers = snapshot.providers.map((p) => presentProvider(p, ctx, config.orbWindow));
  const orb = presentOrb(snapshot, config);

  return {
    orb,
    panelText: presentPanelText(orb, snapshot, config, ctx),
    popup: presentPopup(snapshot, providers, config.now, messages),
  };
}

interface FormatCtx {
  now: Date;
  timeZone: string;
  locale: string;
  messages: Messages;
}

function presentPopup(
  snapshot: UsageSnapshot,
  providers: ProviderView[],
  now: Date,
  messages: Messages,
): PopupView {
  const oldest = oldestFetchedAt(snapshot.providers);
  return {
    title: messages.title,
    freshnessText: freshnessText(oldest, now, messages),
    refreshLabel: messages.refresh,
    prefsLabel: messages.prefs,
    providers,
  };
}

/** The least-fresh provider fetch, or `null` when there is no data at all. */
function oldestFetchedAt(providers: ProviderUsage[]): string | null {
  let oldest: string | null = null;
  for (const p of providers) {
    if (!p.fetchedAt) continue;
    if (oldest === null || p.fetchedAt < oldest) oldest = p.fetchedAt;
  }
  return oldest;
}

/** The provider's session item — the default window the orb and summary read. */
function sessionOf(provider: ProviderUsage): UsageItem | undefined {
  return provider.items.find((i) => i.kind === "session");
}

/**
 * The item the orb + collapsed summary track, per the `orb-window` setting:
 * the session item, or the (aggregate) weekly item. Falls back to session when
 * the chosen window has no item so the header never goes blank unnecessarily.
 */
function trackedItemOf(provider: ProviderUsage, orbWindow: OrbWindow): UsageItem | undefined {
  const kind = orbWindow === "weekly" ? "weekly" : "session";
  return provider.items.find((i) => i.kind === kind) ?? sessionOf(provider);
}

function presentProvider(
  provider: ProviderUsage,
  ctx: FormatCtx,
  orbWindow: OrbWindow,
): ProviderView {
  const errored = provider.status === "error";
  const tracked = trackedItemOf(provider, orbWindow);

  const summary = summaryFor(provider, tracked, errored);

  return {
    id: provider.provider,
    name: provider.label,
    iconId: provider.provider,
    orbFillPct: summary.fillPct,
    orbColor: summary.color,
    summaryReadout: summary.readout,
    summaryColor: summary.color,
    plan: provider.plan,
    stale: provider.stale,
    staleText: provider.stale ? ctx.messages.stale : null,
    errorText: errored ? provider.error ?? ctx.messages.errorFallback : null,
    bars: provider.items.map((item) => presentBar(item, ctx)),
  };
}

/**
 * The collapsed header readout/level/color: the tracked window's *remaining*
 * quota (100 − used) in its own severity color — the same idiom as the orb it
 * sits beside, so the number and the orb never disagree.
 */
function summaryFor(provider: ProviderUsage, tracked: UsageItem | undefined, errored: boolean) {
  if (errored) return { readout: "—", color: severityFromStatus("error"), fillPct: 0 };
  if (tracked && tracked.usedPct != null) {
    const remaining = clampPct(100 - tracked.usedPct);
    return { readout: `${remaining}%`, color: severityFromStatus(tracked.status), fillPct: remaining };
  }
  return { readout: "—", color: severityFromStatus(provider.status), fillPct: 0 };
}

function presentBar(item: UsageItem, ctx: FormatCtx): BarView {
  const isAmount = item.display === "amount";
  return {
    id: item.id,
    label: item.label,
    fillPct: fillFor(item),
    color: severityFromStatus(item.status),
    readout: isAmount
      ? remainingAmountReadout({
          used: item.used,
          limit: item.limit,
          unit: item.unit,
          messages: ctx.messages,
        })
      : percentReadout(item.usedPct, ctx.messages),
    resetText: resetText({
      resetsAt: item.resetsAt,
      windowSeconds: item.windowSeconds,
      now: ctx.now,
      timeZone: ctx.timeZone,
      locale: ctx.locale,
      messages: ctx.messages,
    }),
    windowHint: windowHint(item.windowSeconds, ctx.messages),
  };
}

/** Bars drain: the fill is what is *left*. Uncapped/balance-only items fill `null`. */
function fillFor(item: UsageItem): number | null {
  if (item.display === "amount") {
    const { used, limit } = item;
    if (typeof used === "number" && typeof limit === "number" && limit > 0) {
      return clampPct(((limit - used) / limit) * 100);
    }
    return null;
  }
  return item.usedPct != null ? clampPct(100 - item.usedPct) : null;
}

function percentReadout(usedPct: number | null, messages: Messages): string {
  return usedPct != null ? `${clampPct(100 - usedPct)}%` : messages.unlimited;
}

/**
 * The orb drains: fill, color/stroke and readout all come from the *same* window
 * the user tracks (`orb-window`, default session) on the principal provider — one
 * self-consistent object, never a full-but-orange contradiction.
 */
function presentOrb(snapshot: UsageSnapshot, config: UiConfig): OrbView {
  const principal = selectPrincipal(snapshot.providers, config.principalProvider);
  if (!principal) {
    return { fillPct: 0, color: "green", strokeColor: "green", readout: "—" };
  }

  const tracked = trackedItemOf(principal, config.orbWindow);
  const color = severityFromStatus(tracked?.status ?? principal.status);
  const remaining = principalRemaining(principal, config.orbWindow);
  return {
    fillPct: remaining ?? 0,
    color,
    strokeColor: color,
    readout: remaining != null ? `${remaining}%` : "—",
  };
}

function selectPrincipal(providers: ProviderUsage[], principalId: string): ProviderUsage | null {
  return providers.find((p) => p.provider === principalId) ?? providers[0] ?? null;
}

/** Remaining % of the tracked window, or `null` when it has no readable value. */
function principalRemaining(principal: ProviderUsage, orbWindow: OrbWindow): number | null {
  const tracked = trackedItemOf(principal, orbWindow);
  if (!tracked || tracked.usedPct == null) return null;
  return clampPct(100 - tracked.usedPct);
}

function presentPanelText(
  orb: OrbView,
  snapshot: UsageSnapshot,
  config: UiConfig,
  ctx: FormatCtx,
): string {
  switch (config.panelMode) {
    case "icon-only":
      return "";
    case "compact": {
      const reset = principalSessionResetCompact(snapshot, config, ctx);
      return reset ? `${orb.readout} · ${reset}` : orb.readout;
    }
    case "icon-percent":
    default:
      return orb.readout;
  }
}

/** "3h12m" for the compact panel label, from the reset of the tracked window. */
function principalSessionResetCompact(
  snapshot: UsageSnapshot,
  config: UiConfig,
  ctx: FormatCtx,
): string | null {
  const principal = selectPrincipal(snapshot.providers, config.principalProvider);
  const tracked = principal ? trackedItemOf(principal, config.orbWindow) : undefined;
  if (!tracked?.resetsAt) return null;
  const reset = new Date(tracked.resetsAt);
  if (Number.isNaN(reset.getTime())) return null;
  return formatHoursMinutesCompact(reset.getTime() - ctx.now.getTime());
}
