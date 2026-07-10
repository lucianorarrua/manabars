/**
 * The pure presenter: `(UsageSnapshot, UiConfig)` → a fully resolved
 * `WidgetView` the GJS layer paints verbatim. This is where *all* UI logic
 * lives — severity→color, used-vs-remaining, session summary, worst-status orb
 * color, reset/window formatting, freshness, panel modes — so it is testable
 * without a running GNOME Shell (spec #8, ADR 0005).
 */

import type { ProviderUsage, UsageItem, UsageSnapshot } from "@manabars/core";
import {
  amountReadout,
  clampPct,
  formatHoursMinutesCompact,
  freshnessText,
  resetText,
  severityFromStatus,
  windowHint,
} from "./format.js";
import type { BarView, OrbView, PopupView, ProviderView, UiConfig, WidgetView } from "./types.js";

const DEFAULT_TIME_ZONE = "UTC";
const DEFAULT_LOCALE = "es";

/** Static Spanish chrome, matching design/mockup.html. */
const TEXT = {
  title: "USO DE IA",
  refresh: "Actualizar todo",
  prefs: "Preferencias",
  stale: "· datos viejos",
  errorFallback: "Error",
} as const;

export function presentWidget(snapshot: UsageSnapshot, config: UiConfig): WidgetView {
  const timeZone = config.timeZone ?? DEFAULT_TIME_ZONE;
  const locale = config.locale ?? DEFAULT_LOCALE;
  const ctx = { now: config.now, timeZone, locale };

  const providers = snapshot.providers.map((p) => presentProvider(p, ctx));
  const orb = presentOrb(snapshot, config);

  return {
    orb,
    panelText: presentPanelText(orb, snapshot, config, ctx),
    popup: presentPopup(snapshot, providers, config.now),
  };
}

interface FormatCtx {
  now: Date;
  timeZone: string;
  locale: string;
}

function presentPopup(
  snapshot: UsageSnapshot,
  providers: ProviderView[],
  now: Date,
): PopupView {
  const oldest = oldestFetchedAt(snapshot.providers);
  return {
    title: TEXT.title,
    freshnessText: freshnessText(oldest, now),
    refreshLabel: TEXT.refresh,
    prefsLabel: TEXT.prefs,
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

/** The provider's session item — the one the orb and the collapsed summary read. */
function sessionOf(provider: ProviderUsage): UsageItem | undefined {
  return provider.items.find((i) => i.kind === "session");
}

function presentProvider(provider: ProviderUsage, ctx: FormatCtx): ProviderView {
  const errored = provider.status === "error";
  const session = sessionOf(provider);

  const summary = summaryFor(provider, session, errored);

  return {
    id: provider.provider,
    name: provider.label,
    iconId: provider.provider,
    summaryReadout: summary.readout,
    summaryColor: summary.color,
    plan: provider.plan,
    stale: provider.stale,
    staleText: provider.stale ? TEXT.stale : null,
    errorText: errored ? provider.error ?? TEXT.errorFallback : null,
    bars: provider.items.map((item) => presentBar(item, ctx)),
  };
}

function summaryFor(provider: ProviderUsage, session: UsageItem | undefined, errored: boolean) {
  if (errored) return { readout: "—", color: severityFromStatus("error") };
  if (session && session.usedPct != null) {
    // Collapsed shows the session % *used* (the popup's fill idiom), in its own
    // severity color.
    return { readout: `${clampPct(session.usedPct)}%`, color: severityFromStatus(session.status) };
  }
  return { readout: "—", color: severityFromStatus(provider.status) };
}

function presentBar(item: UsageItem, ctx: FormatCtx): BarView {
  const isAmount = item.display === "amount";
  return {
    id: item.id,
    label: item.label,
    fillPct: fillFor(item),
    color: severityFromStatus(item.status),
    readout: isAmount
      ? amountReadout({ used: item.used, limit: item.limit, unit: item.unit })
      : percentReadout(item.usedPct),
    resetText: resetText({
      resetsAt: item.resetsAt,
      windowSeconds: item.windowSeconds,
      now: ctx.now,
      timeZone: ctx.timeZone,
      locale: ctx.locale,
    }),
    windowHint: windowHint(item.windowSeconds),
  };
}

/** Bars fill with usage. Uncapped percent and balance-only amounts fill `null`. */
function fillFor(item: UsageItem): number | null {
  if (item.display === "amount") {
    const { used, limit } = item;
    if (typeof used === "number" && typeof limit === "number" && limit > 0) {
      return clampPct((used / limit) * 100);
    }
    return null;
  }
  return item.usedPct != null ? clampPct(item.usedPct) : null;
}

function percentReadout(usedPct: number | null): string {
  return usedPct != null ? `${clampPct(usedPct)}%` : "Sin límite";
}

/**
 * The orb drains: fill + readout are the principal provider's remaining session
 * quota (100 − usedPct); color/stroke are its *worst* status so a hot weekly
 * window still alerts even when the session is fine.
 */
function presentOrb(snapshot: UsageSnapshot, config: UiConfig): OrbView {
  const principal = selectPrincipal(snapshot.providers, config.principalProvider);
  if (!principal) {
    return { fillPct: 0, color: "green", strokeColor: "green", readout: "—" };
  }

  const color = severityFromStatus(principal.status);
  const remaining = principalRemaining(principal);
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

/** Remaining session %, or `null` when the principal has no readable session. */
function principalRemaining(principal: ProviderUsage): number | null {
  const session = sessionOf(principal);
  if (!session || session.usedPct == null) return null;
  return clampPct(100 - session.usedPct);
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

/** "3h12m" for the compact panel label, from the principal session reset. */
function principalSessionResetCompact(
  snapshot: UsageSnapshot,
  config: UiConfig,
  ctx: FormatCtx,
): string | null {
  const principal = selectPrincipal(snapshot.providers, config.principalProvider);
  const session = principal ? sessionOf(principal) : undefined;
  if (!session?.resetsAt) return null;
  const reset = new Date(session.resetsAt);
  if (Number.isNaN(reset.getTime())) return null;
  return formatHoursMinutesCompact(reset.getTime() - ctx.now.getTime());
}
