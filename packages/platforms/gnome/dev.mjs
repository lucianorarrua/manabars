/**
 * Dev loop for the GNOME extension — the closest thing to web-style hot reload.
 *
 * GNOME Shell loads an extension's JS once and (on Wayland) can't restart in
 * place, so "reload" means: rebuild with esbuild on every save and relaunch a
 * *nested* GNOME Shell (a window, isolated from your real session). Save a file →
 * bundle rebuilds → the nested shell restarts with the new code.
 *
 *   node dev.mjs            # watch + nested shell (auto-reload)
 *   node dev.mjs --no-shell # watch + rebuild only (you manage the shell)
 */

import { context } from "esbuild";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { OUT, UUID, buildOptions, copyAssets, prepareOut } from "./esbuild.config.mjs";

const NO_SHELL = process.argv.includes("--no-shell");

/** Symlink the built dir into the user extensions dir so rebuilds are picked up. */
function installSymlink() {
  const dir = join(homedir(), ".local/share/gnome-shell/extensions");
  mkdirSync(dir, { recursive: true });
  const target = join(dir, UUID);
  rmSync(target, { recursive: true, force: true });
  symlinkSync(OUT, target);
  console.log(`● installed ${target} → ${OUT}`);
}

/** Append the extension to enabled-extensions (dconf is shared with the nested shell). */
function enableExtension() {
  try {
    const raw = execFileSync("gsettings", ["get", "org.gnome.shell", "enabled-extensions"])
      .toString()
      .trim();
    if (raw.includes(UUID)) return;
    const list = raw.startsWith("@as") ? [] : JSON.parse(raw.replace(/'/g, '"'));
    list.push(UUID);
    const serialized = `[${list.map((u) => `'${u}'`).join(", ")}]`;
    execFileSync("gsettings", ["set", "org.gnome.shell", "enabled-extensions", serialized]);
    console.log(`● enabled ${UUID}`);
  } catch (error) {
    console.warn(`! could not enable via gsettings: ${error.message}`);
  }
}

let shell = null;
function startShell() {
  if (NO_SHELL) return;
  shell = spawn("dbus-run-session", ["--", "gnome-shell", "--nested", "--wayland"], {
    stdio: "inherit",
    detached: true,
    env: { ...process.env, MUTTER_DEBUG_DUMMY_MODE_SPECS: "1400x900" },
  });
}
function stopShell() {
  if (!shell) return;
  try {
    process.kill(-shell.pid, "SIGTERM"); // kill the whole dbus-run-session group
  } catch {
    /* already gone */
  }
  shell = null;
}

let shellStarted = false;
const reloadPlugin = {
  name: "manabars-reload",
  setup(b) {
    b.onEnd((result) => {
      copyAssets();
      if (result.errors.length) {
        console.error("✗ build errors — shell not reloaded");
        return;
      }
      if (shellStarted && !NO_SHELL) {
        console.log("↻ rebuilt → restarting nested shell");
        stopShell();
        setTimeout(startShell, 400);
      } else if (shellStarted) {
        console.log("↻ rebuilt (run the shell yourself to see changes)");
      }
    });
  },
};

prepareOut();
const ctx = await context({ ...buildOptions, plugins: [reloadPlugin] });
await ctx.rebuild(); // guaranteed initial build (assets in place)
installSymlink();
enableExtension();
startShell();
shellStarted = true;
await ctx.watch();

process.on("SIGINT", () => {
  stopShell();
  ctx.dispose().finally(() => process.exit(0));
});

console.log(
  NO_SHELL
    ? "watching src/ … rebuild-only (Ctrl+C to stop)"
    : "watching src/ … save a file to rebuild + reload the nested shell (Ctrl+C to stop)",
);
