/**
 * Renders a `PopupView` into the indicator's PopupMenu: a header with the
 * "act. hace Xs" freshness, one collapsible accordion row per provider
 * (collapsed header = logo + brand-colored name + plan chip + a mana orb +
 * remaining %; expanded = every item as a *draining* mana bar with reset &
 * window hints), stale/error states, and the "Actualizar todo" action.
 *
 * Everything reads the same "remaining" idiom (orb, bars and % all show what is
 * left). The orb only lives in the collapsed header; the expanded body is bars.
 *
 * The renderer keeps the set of expanded providers so a poll-driven rebuild
 * doesn't fold the accordion back up.
 */

import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import St from "gi://St";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";

import { ManaOrb } from "./orb.js";

/** Size of the per-provider header orb, in px. */
const HEADER_ORB_SIZE = 28;

export class PopupRenderer {
  constructor(menu, { onRefresh, onOpenPrefs, logosPath }) {
    this._menu = menu;
    this._onRefresh = onRefresh;
    this._onOpenPrefs = onOpenPrefs;
    this._logosPath = logosPath ?? null;
    this._expanded = new Set();
    this._lastView = null;
  }

  /**
   * A tinted provider logo, falling back to the default mark for unknown
   * providers. The files are named `*-symbolic.svg` so St recolors them to the
   * popup foreground (like the labels) instead of rendering them raw/black.
   */
  _logoIcon(iconId) {
    let file = this._logosPath ? `${this._logosPath}/${iconId}-symbolic.svg` : null;
    if (file && !Gio.File.new_for_path(file).query_exists(null)) {
      file = `${this._logosPath}/default-symbolic.svg`;
    }
    const icon = new St.Icon({
      style_class: "manabars-provider-logo",
      icon_size: 18,
      y_align: Clutter.ActorAlign.CENTER,
    });
    if (file) icon.gicon = Gio.icon_new_for_string(file);
    return icon;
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
    // Each provider is a self-contained card (design/mockup.html §1c) so the
    // separation between providers reads clearly. Header + accordion body both
    // live inside one card container, in a single passive menu item.
    const item = new PopupMenu.PopupBaseMenuItem({
      reactive: false,
      can_focus: false,
      style_class: "manabars-provider-item",
    });
    const card = new St.BoxLayout({
      vertical: true,
      x_expand: true,
      style_class: "manabars-provider-card",
    });
    // A reactive St.Button inside a non-reactive item: clicking it toggles the
    // accordion without emitting the menu-item `activate` that would close the
    // whole popup (issue: expanding a provider closed the widget).
    const button = new St.Button({ x_expand: true, style_class: "manabars-provider-row" });
    const row = new St.BoxLayout({ x_expand: true, style_class: "manabars-bar-head" });

    row.add_child(this._logoIcon(provider.iconId));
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

    // The header orb mirrors the panel chip for this provider: same remaining
    // level + severity color as the % beside it. Hidden on error (nothing to fill).
    if (!provider.errorText) {
      const orb = new ManaOrb(HEADER_ORB_SIZE);
      orb.setState(provider.orbFillPct, provider.orbColor);
      row.add_child(orb);
    }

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
    button.set_child(row);
    card.add_child(button);

    // The expandable body: error text, or every item as a bar.
    const body = new St.BoxLayout({
      vertical: true,
      x_expand: true,
      style_class: "manabars-provider-body",
    });
    body.visible = isExpanded;
    if (provider.errorText) {
      body.add_child(new St.Label({ text: provider.errorText, style_class: "manabars-error" }));
    } else {
      for (const bar of provider.bars) body.add_child(buildBar(bar));
    }

    button.connect("clicked", () => {
      const nowExpanded = !body.visible;
      body.visible = nowExpanded;
      arrow.icon_name = nowExpanded ? "pan-down-symbolic" : "pan-end-symbolic";
      if (nowExpanded) this._expanded.add(provider.id);
      else this._expanded.delete(provider.id);
    });

    card.add_child(body);
    item.add_child(card);
    this._menu.addMenuItem(item);
  }

  _addSeparator() {
    this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
  }

  _addActions(refreshLabel, prefsLabel) {
    // Both actions share one flat, full-width button style so they line up and
    // read identically. Using St.Buttons (not PopupImageMenuItem) also keeps the
    // popup open on click — refresh updates in place; prefs opens its own window,
    // and the popup closes naturally when focus leaves it.
    this._menu.addMenuItem(
      this._actionRow(refreshLabel, "view-refresh-symbolic", () => this._onRefresh?.()),
    );
    this._menu.addMenuItem(
      this._actionRow(prefsLabel, "emblem-system-symbolic", () => this._onOpenPrefs?.()),
    );
  }

  _actionRow(label, iconName, onClick) {
    const item = new PopupMenu.PopupBaseMenuItem({
      reactive: false,
      can_focus: false,
      style_class: "manabars-provider-item",
    });
    const button = new St.Button({ x_expand: true, style_class: "manabars-action" });
    const box = new St.BoxLayout({ x_expand: true, style_class: "manabars-action-box" });
    box.add_child(
      new St.Icon({ icon_name: iconName, icon_size: 16, y_align: Clutter.ActorAlign.CENTER }),
    );
    box.add_child(
      new St.Label({ text: label, x_expand: true, y_align: Clutter.ActorAlign.CENTER }),
    );
    button.set_child(box);
    button.connect("clicked", () => onClick());
    item.add_child(button);
    return item;
  }
}

/** One mana bar: label + readout, a proportional remaining-fill track, reset/window. */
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

  // A horizontal St.BoxLayout packs its child from the left, so the fill grows
  // left-to-right (St.Bin re-centered it, which is why it looked centered).
  const track = new St.BoxLayout({ x_expand: true, style_class: "manabars-bar-track" });
  const fill = new St.Widget({ style_class: `manabars-bar-fill severity-${bar.color}` });
  track.add_child(fill);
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
