/**
 * Typed message catalog for the extension's own native prefs chrome (section
 * titles, subtitles, combo labels, descriptions). These strings live outside the
 * presenter — they are the libadwaita window's own literals — so #46's presenter
 * catalog does not cover them; this is the mirror of that approach for prefs.js.
 *
 * Deliberately a lightweight per-locale record, NOT gettext/GResource. Gettext
 * keys off the SYSTEM locale (LANG), but our language is user-selected via our own
 * `locale` GSetting and must also drive the presenter (#48). A gettext domain
 * would ignore that setting, so the native chrome and the popup content could
 * disagree. Selecting the table by the `locale` GSetting keeps both in lockstep
 * and matches the repo's deliberate avoidance of heavy i18n frameworks (#46).
 *
 * The `es` table reproduces the strings prefs.js shipped verbatim (AGENTS.md
 * fidelity rule); `en` is the default an unknown/absent locale falls back to.
 * Provider brand names (Claude, Codex, …) and credential path hints
 * (~/.claude/…) are NOT translated — they stay literal in prefs.js.
 */

/** The strings the preferences window renders. `{name}` is filled by {@link fill}. */
const CATALOG = {
  en: {
    generalTitle: "General",
    principalTitle: "Primary provider",
    principalSubtitle: "The one shown in the panel orb",
    panelModeTitle: "Panel label",
    panelModeIconPercent: "Icon + %",
    panelModeIconOnly: "Icon only",
    panelModeCompact: "Compact (icon + % · reset)",
    orbWindowTitle: "The orb follows",
    orbWindowSubtitle: "Which window the orb shows (level and color)",
    orbWindowSession: "Session",
    orbWindowWeekly: "Weekly",
    themeTitle: "Theme",
    themeSubtitle: "Auto follows the system theme",
    themeAuto: "Automatic",
    themeLight: "Light",
    themeDark: "Dark",
    intervalTitle: "Refresh interval",
    intervalSubtitle: "Seconds between queries (minimum 300)",
    languageTitle: "Language",
    languageSubtitle: "The popup switches on the next tick; this window re-localizes when reopened",
    providersTitle: "Providers",
    providersDescription:
      "Enable the ones you use and, if needed, point to another credential path or paste your API key",
    apiKeyLabel: "API key · {name}",
    credentialPathLabel: "Credential path · {name}",
    requiresApiKey: "Requires API key",
    cursorCookieHint: "Uses your cursor.com browser session",
  },
  es: {
    generalTitle: "General",
    principalTitle: "Proveedor primario",
    principalSubtitle: "El que se muestra en el orbe del panel",
    panelModeTitle: "Etiqueta del panel",
    panelModeIconPercent: "Ícono + %",
    panelModeIconOnly: "Solo ícono",
    panelModeCompact: "Compacto (ícono + % · reinicio)",
    orbWindowTitle: "El orbe sigue",
    orbWindowSubtitle: "Qué ventana muestra el orbe (nivel y color)",
    orbWindowSession: "Sesión",
    orbWindowWeekly: "Semanal",
    themeTitle: "Tema",
    themeSubtitle: "Auto sigue el tema del sistema",
    themeAuto: "Automático",
    themeLight: "Claro",
    themeDark: "Oscuro",
    intervalTitle: "Intervalo de refresco",
    intervalSubtitle: "Segundos entre consultas (mínimo 300)",
    languageTitle: "Idioma",
    languageSubtitle: "El popup cambia en el próximo tick; esta ventana se re-traduce al reabrirla",
    providersTitle: "Proveedores",
    providersDescription:
      "Activá los que uses y, si hace falta, apuntá a otra ruta de credenciales o pegá tu API key",
    apiKeyLabel: "API key · {name}",
    credentialPathLabel: "Ruta de credenciales · {name}",
    requiresApiKey: "Requiere API key",
    cursorCookieHint: "Usa la sesión de cursor.com en tu navegador",
  },
};

/** English is the default (matches the `locale` GSetting default, #48). */
const DEFAULT_LOCALE = "en";

/**
 * Resolve the prefs catalog for a `locale` GSetting value, falling back to the
 * English default for an unknown or absent locale.
 */
export function prefsMessages(locale) {
  return CATALOG[locale] ?? CATALOG[DEFAULT_LOCALE];
}

/** Substitute `{name}` placeholders in a template from `vars`. */
export function fill(template, vars = {}) {
  return template.replace(/\{(\w+)\}/g, (_, name) => (name in vars ? String(vars[name]) : `{${name}}`));
}
