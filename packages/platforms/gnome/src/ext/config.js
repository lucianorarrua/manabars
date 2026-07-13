/**
 * Read GSettings into the two config shapes the rest of the extension needs:
 * the core's `ManabarsConfig` (which providers, credential overrides, interval,
 * the fixed 70/90 thresholds) and the presenter's `UiConfig` (principal
 * provider, panel mode, locale/zone). Thresholds are fixed in the MVP (spec #8).
 */

const POLL_FLOOR_SEC = 300;
const WARN_PCT = 70;
const EXHAUSTED_PCT = 90;

/** Provider id → its `enable-*` GSettings key, in a stable display order. */
const PROVIDER_ENABLE_KEYS = [
  ["anthropic", "enable-anthropic"],
  ["openai", "enable-openai"],
  ["google", "enable-google"],
  ["copilot", "enable-copilot"],
  ["cursor", "enable-cursor"],
  ["openrouter", "enable-openrouter"],
  ["zai", "enable-zai"],
];

/** File-credential providers → their path-override GSettings key. */
const CREDENTIAL_PATH_KEYS = [
  ["anthropic", "anthropic-credential-path"],
  ["openai", "openai-credential-path"],
  ["google", "google-credential-path"],
  ["copilot", "copilot-credential-path"],
];

/** Key-based providers → their API-key GSettings key. */
const API_KEY_KEYS = [
  ["openrouter", "openrouter-api-key"],
  ["zai", "zai-api-key"],
];

/** Providers enabled in prefs, in a stable display order. */
export function enabledProviders(settings) {
  const providers = [];
  for (const [provider, key] of PROVIDER_ENABLE_KEYS) {
    if (settings.get_boolean(key)) providers.push(provider);
  }
  return providers;
}

export function pollIntervalSec(settings) {
  return Math.max(POLL_FLOOR_SEC, settings.get_int("poll-interval"));
}

/**
 * Build the core config. Empty credential-path strings mean "use the default";
 * empty API keys are omitted so the adapter surfaces its own "no API key"
 * error. Only enabled providers are passed, so unused keys are inert.
 */
export function coreConfig(settings) {
  const credentialPaths = {};
  for (const [provider, key] of CREDENTIAL_PATH_KEYS) {
    const value = settings.get_string(key);
    if (value) credentialPaths[provider] = value;
  }

  const apiKeys = {};
  for (const [provider, key] of API_KEY_KEYS) {
    const value = settings.get_string(key);
    if (value) apiKeys[provider] = value;
  }

  return {
    providers: enabledProviders(settings),
    credentialPaths,
    apiKeys,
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
    locale: settings.get_string("locale"),
  };
}

export function theme(settings) {
  return settings.get_string("theme");
}
