/**
 * Extension entry (GNOME Shell 50, ESM). Enable adds the ManaBars indicator to
 * the panel; disable tears it down cleanly (heartbeat removed, actor destroyed).
 */

import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

import { ManabarsIndicator } from "./indicator.js";

export default class ManabarsExtension extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._indicator = new ManabarsIndicator(this._settings, () => this.openPreferences(), this.path);
    Main.panel.addToStatusArea(this.uuid, this._indicator);
  }

  disable() {
    this._indicator?.destroy();
    this._indicator = null;
    this._settings = null;
  }
}
