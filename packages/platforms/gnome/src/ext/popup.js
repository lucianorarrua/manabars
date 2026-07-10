/**
 * Renders a `PopupView` into the indicator's PopupMenu, faithful to
 * design/mockup.html §1b/1c: a header with the "act. hace Xs" freshness, one
 * collapsible accordion row per provider (collapsed = dot + name + plan chip +
 * session %; expanded = every item as a used-fill mana bar with reset & window
 * hints), stale/error states, and the "Actualizar todo" action.
 *
 * The renderer keeps the set of expanded providers so a poll-driven rebuild
 * doesn't fold the accordion back up.
 */

import Clutter from "gi://Clutter";
import St from "gi://St";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";

export class PopupRenderer {
  constructor(menu, { onRefresh, onOpenPrefs }) {
    this._menu = menu;
    this._onRefresh = onRefresh;
    this._onOpenPrefs = onOpenPrefs;
    this._expanded = new Set();
    this._lastView = null;
  }

  /** Full rebuild from a view-model; cheap enough at the 300s+ poll cadence. */
  render(view) {
    this._lastView = view;
    this._menu.removeAll();
    this._addHeader(view.title, view.freshnessText);

    for (const provider of view.providers) {
      this._addProvider(provider);
    }

    this._addSeparator();
    this._addActions(view.refreshLabel, view.prefsLabel);
  }

  _addHeader(title, freshnessText) {
    const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
    const box = new St.BoxLayout({ x_expand: true, style_class: "manabars-header" });
    box.add_child(new St.Label({ text: title, style_class: "manabars-title", x_expand: true }));
    box.add_child(
      new St.Label({
        text: freshnessText,
        style_class: "manabars-freshness",
        y_align: Clutter.ActorAlign.CENTER,
      }),
    );
    item.add_child(box);
    this._menu.addMenuItem(item);
  }

  _addProvider(provider) {
    const header = new PopupMenu.PopupBaseMenuItem({ style_class: "manabars-provider-row" });
    const row = new St.BoxLayout({ x_expand: true, style_class: "manabars-bar-head" });

    row.add_child(
      new St.Widget({
        style_class: `manabars-provider-dot manabars-dot-${provider.iconId}`,
        y_align: Clutter.ActorAlign.CENTER,
      }),
    );
    row.add_child(
      new St.Label({
        text: provider.name,
        style_class: "manabars-provider-name",
        y_align: Clutter.ActorAlign.CENTER,
      }),
    );
    if (provider.plan) {
      row.add_child(
        new St.Label({
          text: provider.plan,
          style_class: "manabars-plan-chip",
          y_align: Clutter.ActorAlign.CENTER,
        }),
      );
    }
    if (provider.staleText) {
      row.add_child(
        new St.Label({
          text: provider.staleText,
          style_class: "manabars-stale-marker",
          y_align: Clutter.ActorAlign.CENTER,
        }),
      );
    }

    const spacer = new St.Widget({ x_expand: true });
    row.add_child(spacer);

    row.add_child(
      new St.Label({
        text: provider.summaryReadout,
        style_class: `manabars-summary severity-${provider.summaryColor}`,
        y_align: Clutter.ActorAlign.CENTER,
      }),
    );

    const isExpanded = this._expanded.has(provider.id);
    const arrow = new St.Icon({
      icon_name: isExpanded ? "pan-down-symbolic" : "pan-end-symbolic",
      icon_size: 14,
      y_align: Clutter.ActorAlign.CENTER,
    });
    row.add_child(arrow);
    header.add_child(row);

    // The expandable body: error text, or every item as a bar.
    const body = new St.BoxLayout({ vertical: true, x_expand: true });
    body.visible = isExpanded;
    if (provider.errorText) {
      body.add_child(new St.Label({ text: provider.errorText, style_class: "manabars-error" }));
    } else {
      for (const bar of provider.bars) body.add_child(buildBar(bar));
    }

    header.connect("activate", () => {
      const nowExpanded = !body.visible;
      body.visible = nowExpanded;
      arrow.icon_name = nowExpanded ? "pan-down-symbolic" : "pan-end-symbolic";
      if (nowExpanded) this._expanded.add(provider.id);
      else this._expanded.delete(provider.id);
    });

    this._menu.addMenuItem(header);
    const bodyItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
    bodyItem.add_child(body);
    this._menu.addMenuItem(bodyItem);
  }

  _addSeparator() {
    this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
  }

  _addActions(refreshLabel, prefsLabel) {
    const refresh = new PopupMenu.PopupImageMenuItem(refreshLabel, "view-refresh-symbolic");
    refresh.connect("activate", () => this._onRefresh?.());
    this._menu.addMenuItem(refresh);

    const prefs = new PopupMenu.PopupImageMenuItem(prefsLabel, "emblem-system-symbolic");
    prefs.connect("activate", () => this._onOpenPrefs?.());
    this._menu.addMenuItem(prefs);
  }
}

/** One mana bar: label + readout, a proportional used-fill track, reset/window. */
function buildBar(bar) {
  const container = new St.BoxLayout({ vertical: true, x_expand: true, style_class: "manabars-bar" });

  const head = new St.BoxLayout({ x_expand: true, style_class: "manabars-bar-head" });
  head.add_child(
    new St.Label({ text: bar.label, style_class: "manabars-bar-label", x_expand: true }),
  );
  head.add_child(
    new St.Label({
      text: bar.readout,
      style_class: `manabars-bar-readout severity-${bar.color}`,
    }),
  );
  container.add_child(head);

  const track = new St.Bin({ x_expand: true, style_class: "manabars-bar-track" });
  const fill = new St.Widget({ style_class: `manabars-bar-fill severity-${bar.color}` });
  track.set_child(fill);
  // St has no percentage widths; size the fill from the track's actual width.
  const applyFill = () => {
    const pct = bar.fillPct == null ? 0 : Math.max(0, Math.min(100, bar.fillPct));
    fill.set_width(Math.round((track.width * pct) / 100));
  };
  track.connect("notify::width", applyFill);
  container.add_child(track);

  if (bar.resetText || bar.windowHint) {
    const sub = new St.BoxLayout({ x_expand: true, style_class: "manabars-bar-sub" });
    sub.add_child(new St.Label({ text: bar.resetText ?? "", x_expand: true }));
    if (bar.windowHint) sub.add_child(new St.Label({ text: bar.windowHint }));
    container.add_child(sub);
  }

  return container;
}
