/**
 * libadwaita preferences (GNOME Shell 50). Configures the widget and, through
 * GSettings, the core: principal provider, per-provider on/off + credential path
 * overrides, poll interval (≥300 enforced by the schema range), panel display
 * mode, the popup theme (auto/light/dark), and the UI language. Everything is
 * GSettings-bound, so changes apply live — the running indicator listens for
 * `changed` (spec #14).
 *
 * All user-facing chrome strings come from {@link prefsMessages} keyed by the
 * `locale` GSetting (#49). We do NOT use gettext/GResource: gettext keys off the
 * SYSTEM locale (LANG), but our language is user-selected via `locale` and must
 * also drive the presenter (#48) — a gettext domain would ignore that setting, so
 * the native chrome and popup content could disagree. Selecting a per-locale
 * table by `locale` keeps both in lockstep (see prefs-messages.js).
 *
 * The chrome is built at window-open, so a language change re-localizes it the
 * next time Preferences is opened; the presenter content switches live on the
 * next tick (the language row's subtitle notes this).
 */

import Adw from "gi://Adw";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { fill, prefsMessages } from "./prefs-messages.js";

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
    // Localize the chrome for the user-selected language; unknown → English.
    const t = prefsMessages(settings.get_string("locale"));
    const page = new Adw.PreferencesPage();
    window.add(page);

    page.add(this._generalGroup(settings, t));
    page.add(this._providersGroup(settings, t));
  }

  _generalGroup(settings, t) {
    const group = new Adw.PreferencesGroup({ title: t.generalTitle });

    const principal = new Adw.ComboRow({
      title: t.principalTitle,
      subtitle: t.principalSubtitle,
    });
    bindComboEnum(
      principal,
      settings,
      "principal-provider",
      ["anthropic", "openai", "google", "copilot", "cursor", "openrouter", "zai"],
      // Provider brand names are literal — not translated (#49).
      ["Claude", "Codex", "Gemini", "Copilot", "Cursor", "OpenRouter", "z.ai"],
    );
    group.add(principal);

    const panelMode = new Adw.ComboRow({ title: t.panelModeTitle });
    bindComboEnum(
      panelMode,
      settings,
      "panel-mode",
      ["icon-percent", "icon-only", "compact"],
      [t.panelModeIconPercent, t.panelModeIconOnly, t.panelModeCompact],
    );
    group.add(panelMode);

    const orbWindow = new Adw.ComboRow({
      title: t.orbWindowTitle,
      subtitle: t.orbWindowSubtitle,
    });
    bindComboEnum(orbWindow, settings, "orb-window", ["session", "weekly"], [t.orbWindowSession, t.orbWindowWeekly]);
    group.add(orbWindow);

    const theme = new Adw.ComboRow({ title: t.themeTitle, subtitle: t.themeSubtitle });
    bindComboEnum(theme, settings, "theme", ["auto", "light", "dark"], [t.themeAuto, t.themeLight, t.themeDark]);
    group.add(theme);

    // Language picker: writes the `locale` GSetting that #48 threads into the
    // presenter (popup switches live), and that this window reads on reopen.
    // Endonyms ("English"/"Español") are literal, not translated.
    const language = new Adw.ComboRow({ title: t.languageTitle, subtitle: t.languageSubtitle });
    bindComboEnum(language, settings, "locale", ["en", "es"], ["English", "Español"]);
    group.add(language);

    const interval = new Adw.SpinRow({
      title: t.intervalTitle,
      subtitle: t.intervalSubtitle,
      adjustment: new Gtk.Adjustment({ lower: 300, upper: 86400, step_increment: 30, page_increment: 300 }),
    });
    settings.bind("poll-interval", interval, "value", Gio.SettingsBindFlags.DEFAULT);
    group.add(interval);

    return group;
  }

  _providersGroup(settings, t) {
    const group = new Adw.PreferencesGroup({
      title: t.providersTitle,
      description: t.providersDescription,
    });

    // credType: "path" → credential-file override, "apikey" → API key entry,
    // "cookie" → authenticates via the browser session (no field to fill).
    // Path hints (~/.claude/…) are literal filesystem paths — not translated.
    const providers = [
      { title: "Claude", enableKey: "enable-anthropic", credType: "path", credKey: "anthropic-credential-path", hint: "~/.claude/.credentials.json" },
      { title: "Codex", enableKey: "enable-openai", credType: "path", credKey: "openai-credential-path", hint: "~/.codex/auth.json" },
      { title: "Gemini", enableKey: "enable-google", credType: "path", credKey: "google-credential-path", hint: "~/.gemini/oauth_creds.json" },
      { title: "Copilot", enableKey: "enable-copilot", credType: "path", credKey: "copilot-credential-path", hint: "~/.config/github-copilot/apps.json" },
      { title: "Cursor", enableKey: "enable-cursor", credType: "cookie", hint: t.cursorCookieHint },
      { title: "OpenRouter", enableKey: "enable-openrouter", credType: "apikey", credKey: "openrouter-api-key", hint: t.requiresApiKey },
      { title: "z.ai", enableKey: "enable-zai", credType: "apikey", credKey: "zai-api-key", hint: t.requiresApiKey },
    ];

    for (const provider of providers) {
      for (const row of this._providerRows(settings, t, provider)) group.add(row);
    }

    return group;
  }

  _providerRows(settings, t, { title, enableKey, credType, credKey, hint }) {
    const toggle = new Adw.SwitchRow({ title, subtitle: hint });
    settings.bind(enableKey, toggle, "active", Gio.SettingsBindFlags.DEFAULT);

    // Cookie-based providers (Cursor) have nothing to configure here.
    if (credType === "cookie") return [toggle];

    const template = credType === "apikey" ? t.apiKeyLabel : t.credentialPathLabel;
    const entry = new Adw.EntryRow({ title: fill(template, { name: title }) });
    entry.set_show_apply_button(true);
    // For paths, empty means "use the default" (shown in the toggle subtitle).
    settings.bind(credKey, entry, "text", Gio.SettingsBindFlags.DEFAULT);

    return [toggle, entry];
  }
}
