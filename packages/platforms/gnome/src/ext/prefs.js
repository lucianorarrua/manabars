/**
 * libadwaita preferences (GNOME Shell 50). Configures the widget and, through
 * GSettings, the core: principal provider, per-provider on/off + credential path
 * overrides, poll interval (≥300 enforced by the schema range), panel display
 * mode, and the popup theme (auto/light/dark). Everything is GSettings-bound, so
 * changes apply live — the running indicator listens for `changed` (spec #14).
 */

import Adw from "gi://Adw";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

/** Bind an Adw.ComboRow of fixed string values to an enum-typed GSettings key. */
function bindComboEnum(comboRow, settings, key, values, labels) {
  comboRow.model = Gtk.StringList.new(labels);
  const sync = () => {
    const index = values.indexOf(settings.get_string(key));
    comboRow.selected = index < 0 ? 0 : index;
  };
  sync();
  comboRow.connect("notify::selected", () => {
    const value = values[comboRow.selected];
    if (value && value !== settings.get_string(key)) settings.set_string(key, value);
  });
  const changedId = settings.connect(`changed::${key}`, sync);
  comboRow.connect("destroy", () => settings.disconnect(changedId));
}

export default class ManabarsPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings();
    const page = new Adw.PreferencesPage();
    window.add(page);

    page.add(this._generalGroup(settings));
    page.add(this._providersGroup(settings));
  }

  _generalGroup(settings) {
    const group = new Adw.PreferencesGroup({ title: "General" });

    const principal = new Adw.ComboRow({
      title: "Proveedor primario",
      subtitle: "El que se muestra en el orbe del panel",
    });
    bindComboEnum(principal, settings, "principal-provider", ["anthropic", "openai"], ["Claude", "Codex"]);
    group.add(principal);

    const panelMode = new Adw.ComboRow({ title: "Etiqueta del panel" });
    bindComboEnum(
      panelMode,
      settings,
      "panel-mode",
      ["icon-percent", "icon-only", "compact"],
      ["Ícono + %", "Solo ícono", "Compacto (ícono + % · reinicio)"],
    );
    group.add(panelMode);

    const orbWindow = new Adw.ComboRow({
      title: "El orbe sigue",
      subtitle: "Qué ventana muestra el orbe (nivel y color)",
    });
    bindComboEnum(orbWindow, settings, "orb-window", ["session", "weekly"], ["Sesión", "Semanal"]);
    group.add(orbWindow);

    const theme = new Adw.ComboRow({ title: "Tema", subtitle: "Auto sigue el tema del sistema" });
    bindComboEnum(theme, settings, "theme", ["auto", "light", "dark"], ["Automático", "Claro", "Oscuro"]);
    group.add(theme);

    const interval = new Adw.SpinRow({
      title: "Intervalo de refresco",
      subtitle: "Segundos entre consultas (mínimo 300)",
      adjustment: new Gtk.Adjustment({ lower: 300, upper: 86400, step_increment: 30, page_increment: 300 }),
    });
    settings.bind("poll-interval", interval, "value", Gio.SettingsBindFlags.DEFAULT);
    group.add(interval);

    return group;
  }

  _providersGroup(settings) {
    const group = new Adw.PreferencesGroup({
      title: "Proveedores",
      description: "Activá los que uses y, si hace falta, apuntá a otra ruta de credenciales",
    });

    for (const row of this._providerRows(settings, "Claude", "enable-anthropic", "anthropic-credential-path", "~/.claude/.credentials.json")) {
      group.add(row);
    }
    for (const row of this._providerRows(settings, "Codex", "enable-openai", "openai-credential-path", "~/.codex/auth.json")) {
      group.add(row);
    }

    return group;
  }

  _providerRows(settings, title, enableKey, pathKey, placeholder) {
    const toggle = new Adw.SwitchRow({ title, subtitle: placeholder });
    settings.bind(enableKey, toggle, "active", Gio.SettingsBindFlags.DEFAULT);

    const path = new Adw.EntryRow({ title: `Ruta de credenciales · ${title}` });
    path.set_show_apply_button(true);
    // Empty means "use the default" (the toggle's subtitle shows that default).
    settings.bind(pathKey, path, "text", Gio.SettingsBindFlags.DEFAULT);

    return [toggle, path];
  }
}
