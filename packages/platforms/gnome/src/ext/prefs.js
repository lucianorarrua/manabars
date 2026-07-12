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
    bindComboEnum(
      principal,
      settings,
      "principal-provider",
      ["anthropic", "openai", "google", "copilot", "cursor", "openrouter", "zai"],
      ["Claude", "Codex", "Gemini", "Copilot", "Cursor", "OpenRouter", "z.ai"],
    );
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
      description: "Activá los que uses y, si hace falta, apuntá a otra ruta de credenciales o pegá tu API key",
    });

    // credType: "path" → credential-file override, "apikey" → API key entry,
    // "cookie" → authenticates via the browser session (no field to fill).
    const providers = [
      { title: "Claude", enableKey: "enable-anthropic", credType: "path", credKey: "anthropic-credential-path", hint: "~/.claude/.credentials.json" },
      { title: "Codex", enableKey: "enable-openai", credType: "path", credKey: "openai-credential-path", hint: "~/.codex/auth.json" },
      { title: "Gemini", enableKey: "enable-google", credType: "path", credKey: "google-credential-path", hint: "~/.gemini/oauth_creds.json" },
      { title: "Copilot", enableKey: "enable-copilot", credType: "path", credKey: "copilot-credential-path", hint: "~/.config/github-copilot/apps.json" },
      { title: "Cursor", enableKey: "enable-cursor", credType: "cookie", hint: "Usa la sesión de cursor.com en tu navegador" },
      { title: "OpenRouter", enableKey: "enable-openrouter", credType: "apikey", credKey: "openrouter-api-key", hint: "Requiere API key" },
      { title: "z.ai", enableKey: "enable-zai", credType: "apikey", credKey: "zai-api-key", hint: "Requiere API key" },
    ];

    for (const provider of providers) {
      for (const row of this._providerRows(settings, provider)) group.add(row);
    }

    return group;
  }

  _providerRows(settings, { title, enableKey, credType, credKey, hint }) {
    const toggle = new Adw.SwitchRow({ title, subtitle: hint });
    settings.bind(enableKey, toggle, "active", Gio.SettingsBindFlags.DEFAULT);

    // Cookie-based providers (Cursor) have nothing to configure here.
    if (credType === "cookie") return [toggle];

    const label = credType === "apikey" ? `API key · ${title}` : `Ruta de credenciales · ${title}`;
    const entry = new Adw.EntryRow({ title: label });
    entry.set_show_apply_button(true);
    // For paths, empty means "use the default" (shown in the toggle subtitle).
    settings.bind(credKey, entry, "text", Gio.SettingsBindFlags.DEFAULT);

    return [toggle, entry];
  }
}
