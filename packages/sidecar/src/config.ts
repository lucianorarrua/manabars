/**
 * Parse the sidecar's invocation contract — CLI flags plus environment — into
 * the two config shapes the run needs: the core's `ManabarsConfig` and the
 * presenter's UI config (minus `now`, which `main` stamps per run). CLI flags
 * win over environment variables. See ADR 0004 (config in via flags + env).
 *
 * This module is pure (no process/fs access): `argv` and `env` are passed in so
 * it is trivially testable and `main` stays deterministic.
 */

import type { ManabarsConfig, Thresholds } from "@manabars/core";
import type { OrbWindow, PanelMode, UiConfig } from "@manabars/presenter";

/** The presenter inputs the sidecar resolves; `now` is stamped by `main`. */
export type UiConfigBase = Omit<UiConfig, "now">;

/**
 * The invocation config `main` needs — fully derived from `argv`/`env` alone, so
 * `main` stays deterministic (no `process`/fs access). The cache directory is
 * resolved separately ({@link resolveCacheDir}) because it, and only it, needs
 * platform/home to pick a default.
 */
export interface InvocationConfig {
  core: ManabarsConfig;
  /** Providers to force-fresh this run (bypasses the cache interval). */
  refresh: string[];
  ui: UiConfigBase;
}

const PANEL_MODES: readonly PanelMode[] = ["icon-percent", "icon-only", "compact"];
const ORB_WINDOWS: readonly OrbWindow[] = ["session", "weekly"];
const DEFAULT_MIN_INTERVAL_SEC = 300;
/** The repeatable `--credential-path provider=path` flag. */
const CREDENTIAL_PATH_FLAG = "credential-path";
/** Env prefix for per-provider credential paths (`..._ANTHROPIC=/x`). */
const CREDENTIAL_PATH_ENV_PREFIX = "MANABARS_CREDENTIAL_PATH_";

/** A flag whose value pairs a provider with a path, e.g. `anthropic=/x`. */
type Pair = { provider: string; value: string };

/**
 * Minimal flag parser: supports `--flag value`, `--flag=value`, and repeatable
 * flags. Unknown flags are ignored (forward-compatible with newer callers).
 * Values are collected per flag so repeatable flags (`--credential-path`) keep
 * every occurrence.
 */
function parseFlags(argv: readonly string[]): Map<string, string[]> {
  const flags = new Map<string, string[]>();
  const push = (name: string, value: string) => {
    const list = flags.get(name);
    if (list) list.push(value);
    else flags.set(name, [value]);
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || !arg.startsWith("--")) continue;
    const body = arg.slice(2);
    const eq = body.indexOf("=");
    if (eq >= 0) {
      push(body.slice(0, eq), body.slice(eq + 1));
    } else {
      // `--flag value`: consume the next token unless it's another flag.
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        push(body, next);
        i++;
      } else {
        push(body, ""); // boolean-ish / missing value
      }
    }
  }
  return flags;
}

function splitList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Parse a positive integer, returning `fallback` on anything non-finite/≤0. */
function parseIntOr(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Parse a finite number in [0, 100], or `undefined` when absent/invalid. */
function parsePct(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
}

function parsePairs(values: readonly string[] | undefined): Pair[] {
  if (!values) return [];
  const pairs: Pair[] = [];
  for (const raw of values) {
    const eq = raw.indexOf("=");
    if (eq <= 0) continue; // needs a non-empty provider and an `=`
    const provider = raw.slice(0, eq).trim();
    const value = raw.slice(eq + 1).trim();
    if (provider && value) pairs.push({ provider, value });
  }
  return pairs;
}

/** Collect `PREFIX_<PROVIDER>=value` env vars into a provider→value map. */
function envMapWithPrefix(env: NodeJS.ProcessEnv, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value && key.startsWith(prefix)) {
      const provider = key.slice(prefix.length).toLowerCase();
      if (provider) out[provider] = value;
    }
  }
  return out;
}

/** OS-appropriate default cache directory when the caller doesn't pass one. */
function defaultCacheDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string {
  const sep = platform === "win32" ? "\\" : "/";
  const join = (...parts: string[]) => parts.join(sep);
  if (platform === "win32") {
    const base = env.LOCALAPPDATA || join(home, "AppData", "Local");
    return join(base, "manabars", "cache");
  }
  if (platform === "darwin") {
    return join(home, "Library", "Caches", "manabars");
  }
  const base = env.XDG_CACHE_HOME || join(home, ".cache");
  return join(base, "manabars");
}

export interface ParseContext {
  platform: NodeJS.Platform;
  /** The user's home directory, for the default cache dir. */
  home: string;
}

/**
 * Resolve `argv` (without the runtime/script prefix) + `env` into the invocation
 * config `main` runs on. Enum flags fall back to their default when malformed
 * rather than aborting the run, so a stray value never blanks the envelope.
 */
export function parseConfig(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
): InvocationConfig {
  const flags = parseFlags(argv);
  const first = (name: string): string | undefined => flags.get(name)?.at(-1);

  // Flag wins over env; env is the fallback.
  const str = (flag: string, envName: string): string | undefined => first(flag) ?? env[envName];

  const providers = (() => {
    const fromFlag = flags.get("providers");
    if (fromFlag) return splitList(fromFlag.join(","));
    return splitList(env.MANABARS_PROVIDERS);
  })();

  const refresh = (() => {
    const fromFlag = flags.get("refresh");
    if (fromFlag) return splitList(fromFlag.join(","));
    return splitList(env.MANABARS_REFRESH);
  })();

  // Credential paths: env (`MANABARS_CREDENTIAL_PATH_<PROVIDER>`) then flags
  // (`--credential-path provider=path`), flags overriding env per provider.
  const credentialPaths: Record<string, string> = envMapWithPrefix(
    env,
    CREDENTIAL_PATH_ENV_PREFIX,
  );
  for (const { provider, value } of parsePairs(flags.get(CREDENTIAL_PATH_FLAG))) {
    credentialPaths[provider] = value;
  }

  // API keys: env only — never a CLI flag, so they don't leak into the process
  // table / `ps` output.
  const apiKeys = envMapWithPrefix(env, "MANABARS_API_KEY_");

  const thresholds: Partial<Thresholds> = {};
  const warn = parsePct(str("warn-pct", "MANABARS_WARN_PCT"));
  const exhausted = parsePct(str("exhausted-pct", "MANABARS_EXHAUSTED_PCT"));
  const paceTolerance = parsePct(str("pace-tolerance-pct", "MANABARS_PACE_TOLERANCE_PCT"));
  if (warn !== undefined) thresholds.warnPct = warn;
  if (exhausted !== undefined) thresholds.exhaustedPct = exhausted;
  if (paceTolerance !== undefined) thresholds.paceTolerancePct = paceTolerance;

  const core: ManabarsConfig = {
    providers,
    minIntervalSec: parseIntOr(
      str("min-interval-sec", "MANABARS_MIN_INTERVAL_SEC"),
      DEFAULT_MIN_INTERVAL_SEC,
    ),
    ...(Object.keys(credentialPaths).length > 0 ? { credentialPaths } : {}),
    ...(Object.keys(apiKeys).length > 0 ? { apiKeys } : {}),
    ...(Object.keys(thresholds).length > 0 ? { thresholds } : {}),
  };

  const panelModeRaw = str("panel-mode", "MANABARS_PANEL_MODE");
  const orbWindowRaw = str("orb-window", "MANABARS_ORB_WINDOW");
  const panelMode: PanelMode = PANEL_MODES.includes(panelModeRaw as PanelMode)
    ? (panelModeRaw as PanelMode)
    : "icon-percent";
  const orbWindow: OrbWindow = ORB_WINDOWS.includes(orbWindowRaw as OrbWindow)
    ? (orbWindowRaw as OrbWindow)
    : "session";

  const timeZone = str("time-zone", "MANABARS_TIME_ZONE");
  const locale = str("locale", "MANABARS_LOCALE");
  const ui: UiConfigBase = {
    // Presenter falls back to the first provider when this is empty/unknown.
    principalProvider: str("principal-provider", "MANABARS_PRINCIPAL_PROVIDER") ?? providers[0] ?? "",
    panelMode,
    orbWindow,
    ...(timeZone ? { timeZone } : {}),
    ...(locale ? { locale } : {}),
  };

  return { core, refresh, ui };
}

/**
 * Resolve the disk cache/settings directory: `--cache-dir` flag, then
 * `MANABARS_CACHE_DIR`, then an OS-appropriate default. Kept apart from
 * {@link parseConfig} because it is the one setting that needs platform/home,
 * and only the composition root (which builds the ports) consumes it.
 */
export function resolveCacheDir(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  ctx: ParseContext,
): string {
  const flag = parseFlags(argv).get("cache-dir")?.at(-1);
  return flag ?? env.MANABARS_CACHE_DIR ?? defaultCacheDir(env, ctx.platform, ctx.home);
}
