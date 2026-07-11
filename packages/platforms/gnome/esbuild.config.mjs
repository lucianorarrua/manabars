/**
 * Shared build pieces for the GNOME extension, used by both `build.mjs` (one-shot)
 * and `dev.mjs` (watch + nested-shell reload). Keeps the esbuild options and the
 * static-asset / schema handling in one place.
 */

import { cpSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = dirname(fileURLToPath(import.meta.url));
export const OUT = join(ROOT, "dist-ext");

/**
 * esbuild options. GJS can't resolve node_modules or transpile TypeScript, so we
 * bundle the core + presenter into plain ESM; everything the shell provides
 * (`gi://*`, `resource://*`, the `cairo` builtin) stays external.
 */
export const buildOptions = {
  entryPoints: {
    extension: join(ROOT, "src/ext/extension.js"),
    prefs: join(ROOT, "src/ext/prefs.js"),
  },
  outdir: OUT,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "firefox115",
  resolveExtensions: [".ts", ".js", ".mjs", ".json"],
  external: ["gi://*", "resource://*", "cairo", "system", "gettext"],
  logLevel: "info",
};

export function prepareOut() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
}

/** Shared cross-platform assets live at the repo root (see assets/README.md). */
const REPO_ROOT = join(ROOT, "..", "..", "..");

/** Copy metadata, stylesheet, provider logos and schema, then compile the schema. */
export function copyAssets() {
  cpSync(join(ROOT, "static/metadata.json"), join(OUT, "metadata.json"));
  cpSync(join(ROOT, "static/stylesheet.css"), join(OUT, "stylesheet.css"));
  // Provider logos are loaded at runtime, so ship them in the bundle.
  cpSync(join(REPO_ROOT, "assets/logos"), join(OUT, "logos"), { recursive: true });
  mkdirSync(join(OUT, "schemas"), { recursive: true });
  cpSync(join(ROOT, "static/schemas"), join(OUT, "schemas"), { recursive: true });
  execFileSync("glib-compile-schemas", [join(OUT, "schemas")], { stdio: "inherit" });
}
