/**
 * Watch mode for the GNOME extension: rebuild `dist-ext/` on every save.
 *
 * There is no web-style hot reload for GNOME Shell — it loads an extension's JS
 * once per session and (on Wayland) can't restart in place. So this script only
 * keeps the bundle fresh; to *see* changes you restart the shell yourself (log
 * out/in on your real session, or relaunch a headless `--virtual-monitor`
 * session). The README documents that loop and its gotchas.
 *
 * Kept deliberately side-effect-free: it writes only `dist-ext/` (same as
 * `build`). Installing the symlink and enabling the extension are one-time manual
 * steps (README), not something a watcher should do to your system on every run.
 */

import { context } from "esbuild";
import { buildOptions, copyAssets, prepareOut } from "./esbuild.config.mjs";

const watchPlugin = {
  name: "manabars-watch",
  setup(build) {
    build.onEnd((result) => {
      copyAssets();
      if (result.errors.length) console.error("✗ build failed");
      else console.log("✓ rebuilt dist-ext/ — restart the shell to load the changes");
    });
  },
};

prepareOut();
const ctx = await context({ ...buildOptions, plugins: [watchPlugin] });
await ctx.watch();

process.on("SIGINT", () => ctx.dispose().finally(() => process.exit(0)));
console.log("watching src/ … rebuilds on save (Ctrl+C to stop)");
