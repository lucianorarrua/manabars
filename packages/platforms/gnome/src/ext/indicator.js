/**
 * The top-bar `PanelMenu.Button`: the always-visible mana orb + panel label, and
 * the popup it opens. Owns the live `@manabars/core` instance, the GLib
 * heartbeat that polls it, and the presenter → view-model → UI pipeline. One
 * broken provider can't blank the widget — the core fails soft and the presenter
 * renders whatever it returns.
 */

import GObject from "gi://GObject";
import GLib from "gi://GLib";
import St from "gi://St";
import Clutter from "gi://Clutter";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";

import { createManabars } from "@manabars/core";
import { presentWidget } from "@manabars/presenter";
import { createPorts } from "./ports.js";
import { coreConfig, pollIntervalSec, theme, uiConfigBase } from "./config.js";
import { ManaOrb } from "./orb.js";
import { PopupRenderer } from "./popup.js";

const ORB_SIZE = 18;

export const ManabarsIndicator = GObject.registerClass(
  class ManabarsIndicator extends PanelMenu.Button {
    _init(settings, openPreferences, extensionPath) {
      super._init(0.5, "ManaBars", false);
      this.add_style_class_name("manabars-panel-button");
      this.menu.box.add_style_class_name("manabars-popup");

      this._settings = settings;
      this._openPreferences = openPreferences;
      this._extensionPath = extensionPath;
      this._timeoutId = 0;
      this._polling = false;
      this._lastSnapshot = null;

      // Panel content: the Cairo orb + the remaining-% label.
      const box = new St.BoxLayout({ style_class: "manabars-panel-box", y_align: Clutter.ActorAlign.CENTER });
      this._orb = new ManaOrb(ORB_SIZE);
      this._label = new St.Label({
        style_class: "manabars-panel-label",
        y_align: Clutter.ActorAlign.CENTER,
      });
      box.add_child(this._orb);
      box.add_child(this._label);
      this.add_child(box);

      this._renderer = new PopupRenderer(this.menu, {
        onRefresh: () => this._poll(true),
        onOpenPrefs: () => this._openPreferences?.(),
        logosPath: extensionPath ? `${extensionPath}/logos` : null,
      });

      this._buildCore();
      this._applyTheme();

      // Refresh on open (honoring the core's cache/interval), plus the heartbeat.
      this.menu.connect("open-state-changed", (_menu, open) => {
        if (open) this._poll(false);
      });
      this._settingsChangedId = this._settings.connect("changed", (_s, key) => {
        // "port-store" is the core's own SettingsStore backing — its writes must
        // not trigger a rebuild/poll loop; only user-facing prefs do.
        if (key !== "port-store") this._onSettingsChanged();
      });

      this._startHeartbeat();
      this._poll(false);
    }

    _buildCore() {
      this._ports = createPorts(this._settings);
      this._manabars = createManabars({ ports: this._ports, config: coreConfig(this._settings) });
    }

    _startHeartbeat() {
      this._stopHeartbeat();
      const interval = pollIntervalSec(this._settings);
      this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
        this._poll(false);
        return GLib.SOURCE_CONTINUE;
      });
    }

    _stopHeartbeat() {
      if (this._timeoutId) {
        GLib.Source.remove(this._timeoutId);
        this._timeoutId = 0;
      }
    }

    _onSettingsChanged() {
      // Rebuild the core (providers/credentials/interval may have changed) and
      // re-render live, then reset the heartbeat and theme.
      this._buildCore();
      this._startHeartbeat();
      this._applyTheme();
      if (this._lastSnapshot) this._render(this._lastSnapshot);
      this._poll(false);
    }

    _applyTheme() {
      const mode = theme(this._settings);
      const actor = this.menu.box;
      actor.remove_style_class_name("manabars-light");
      actor.remove_style_class_name("manabars-dark");
      if (mode === "light") actor.add_style_class_name("manabars-light");
      else if (mode === "dark") actor.add_style_class_name("manabars-dark");
      // "auto" adds neither → the popup follows the shell's Adwaita scheme.
    }

    _poll(refreshAll) {
      if (this._polling) return;
      this._polling = true;

      const options = refreshAll ? { refresh: coreConfig(this._settings).providers } : {};
      this._manabars
        .getSnapshot(options)
        .then((snapshot) => {
          this._lastSnapshot = snapshot;
          this._render(snapshot);
        })
        .catch((error) => {
          this._ports.logger.error(`snapshot failed: ${error?.message ?? error}`);
        })
        .finally(() => {
          this._polling = false;
        });
    }

    _render(snapshot) {
      const view = presentWidget(snapshot, { ...uiConfigBase(this._settings), now: new Date() });
      this._orb.setState(view.orb.fillPct, view.orb.color);
      this._label.text = view.panelText;
      this._label.visible = view.panelText !== "";
      this._renderer.render(view.popup);
    }

    destroy() {
      this._stopHeartbeat();
      if (this._settingsChangedId) {
        this._settings.disconnect(this._settingsChangedId);
        this._settingsChangedId = 0;
      }
      super.destroy();
    }
  },
);
