/**
 * Build the installable GNOME extension into `dist-ext/`.
 *
 * GJS can't resolve node_modules or transpile TypeScript, so esbuild bundles the
 * platform-agnostic pieces (`@manabars/core` + the TS presenter) straight into
 * `extension.js` / `prefs.js` as plain ESM. Everything the shell provides
 * (`gi://*`, `resource://*`, the `cairo` builtin) stays external. Static assets
 * are copied and the GSettings schema is compiled in place.
 */

import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "dist-ext");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: {
    extension: join(root, "src/ext/extension.js"),
    prefs: join(root, "src/ext/prefs.js"),
  },
  outdir: out,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "firefox115",
  resolveExtensions: [".ts", ".js", ".mjs", ".json"],
  external: ["gi://*", "resource://*", "cairo", "system", "gettext"],
  logLevel: "info",
});

// Static assets: metadata, stylesheet, schema.
cpSync(join(root, "static/metadata.json"), join(out, "metadata.json"));
cpSync(join(root, "static/stylesheet.css"), join(out, "stylesheet.css"));
mkdirSync(join(out, "schemas"), { recursive: true });
cpSync(join(root, "static/schemas"), join(out, "schemas"), { recursive: true });

// Compile the GSettings schema so the installed extension is self-contained.
execFileSync("glib-compile-schemas", [join(out, "schemas")], { stdio: "inherit" });

console.log(`\nBuilt extension → ${out}`);
