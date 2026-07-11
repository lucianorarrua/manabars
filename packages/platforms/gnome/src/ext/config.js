/**
 * Read GSettings into the two config shapes the rest of the extension needs:
 * the core's `ManabarsConfig` (which providers, credential overrides, interval,
 * the fixed 70/90 thresholds) and the presenter's `UiConfig` (principal
 * provider, panel mode, locale/zone). Thresholds are fixed in the MVP (spec #8).
 */

const POLL_FLOOR_SEC = 300;
const WARN_PCT = 70;
const EXHAUSTED_PCT = 90;

/** Providers enabled in prefs, in a stable display order. */
export function enabledProviders(settings) {
  const providers = [];
  if (settings.get_boolean("enable-anthropic")) providers.push("anthropic");
  if (settings.get_boolean("enable-openai")) providers.push("openai");
  return providers;
}

export function pollIntervalSec(settings) {
  return Math.max(POLL_FLOOR_SEC, settings.get_int("poll-interval"));
}

/** Build the core config; empty credential-path strings mean "use the default". */
export function coreConfig(settings) {
  const credentialPaths = {};
  const anthropicPath = settings.get_string("anthropic-credential-path");
  const openaiPath = settings.get_string("openai-credential-path");
  if (anthropicPath) credentialPaths.anthropic = anthropicPath;
  if (openaiPath) credentialPaths.openai = openaiPath;

  return {
    providers: enabledProviders(settings),
    credentialPaths,
    minIntervalSec: pollIntervalSec(settings),
    thresholds: { warnPct: WARN_PCT, exhaustedPct: EXHAUSTED_PCT },
  };
}

/** Build the presenter UI config sans `now` (the caller stamps it per render). */
export function uiConfigBase(settings) {
  let timeZone = "UTC";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    // Fall back to UTC if the runtime can't resolve a zone.
  }
  return {
    principalProvider: settings.get_string("principal-provider"),
    panelMode: settings.get_string("panel-mode"),
    orbWindow: settings.get_string("orb-window"),
    timeZone,
    locale: "es",
  };
}

export function theme(settings) {
  return settings.get_string("theme");
}
