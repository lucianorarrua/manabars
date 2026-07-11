# @manabars/gnome

The GNOME Shell 50 extension: a top-bar **mana orb** for your principal provider
plus a popup **accordion** of every Claude/Codex quota, rendered over
[`@manabars/core`](../../core). Built for spec [#8](https://github.com/lucianorarrua/manabars/issues/8).

## Shape

- **[`@manabars/presenter`](../../presenter)** — the pure, platform-agnostic
  presenter (a shared workspace package, no longer a local copy): it maps a core
  `UsageSnapshot` + a `UiConfig` to a fully-resolved `WidgetView` that the GJS
  layer paints verbatim. **All UI logic lives here** (severity→color, the
  "remaining" idiom for orb + bars + summary, the orb's tracked window,
  reset/window formatting, freshness, panel modes) so it is testable without a
  running GNOME Shell. It owns the single automated test seam (Vitest); GNOME
  imports it and only paints the `WidgetView`.
- **`src/ext/`** — the GJS layer (runs only inside gnome-shell):
  - `extension.js` / `prefs.js` — the extension and libadwaita preferences entries.
  - `ports.js` — the six core ports on Gio / libsoup / GLib (fs with atomic
    write-back rename, http, clock, disk cache, GSettings-backed store, logger).
  - `orb.js` / `orb-draw.js` — the Cairo mana orb: an animated liquid sphere
    (waves, bubbles, breathing glow) reproducing `assets/orb/manabars-orb.svg`. The
    drawing (`orb-draw.js`) is pure Cairo so it renders headless for visual
    checks; `orb.js` owns the St actor + the Clutter animation timeline. See
    `design/orb-animation.md`.
  - `popup.js` — the accordion popup (collapsible provider rows, mana bars).
  - `indicator.js` — the panel button: owns the live core, the poll heartbeat,
    and the presenter → view-model → UI pipeline.
  - `config.js` — GSettings → core config (`ManabarsConfig`, thresholds 70/90) +
    presenter `UiConfig`.

## Build & install

GJS can't resolve node_modules or transpile TypeScript, so esbuild bundles the
core + presenter straight into `extension.js` / `prefs.js` (the shell's `gi://*`,
`resource://*` and `cairo` stay external). The UI must stay faithful to
`design/mockup.html` (see [AGENTS.md](../../../AGENTS.md)).

```bash
pnpm --filter @manabars/core build     # produce the core's dist the bundler reads
pnpm --filter @manabars/gnome build    # → dist-ext/ (installable extension)

# install into the user extensions dir, then reload the shell (log out/in on
# Wayland; GNOME 50 dropped --nested — use a headless --virtual-monitor session
# to test without touching your desktop). See the root README for the dev loop.
cp -r dist-ext/. ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io/
gnome-extensions enable manabars@lucianorarrua.github.io
```

For the watch-based dev loop, the headless preview (`pnpm … preview`) and its
gotchas, see the root [README → Desarrollo](../../../README.md#desarrollo).

## Test & typecheck

The presenter — GNOME's only pure, testable logic — now lives in its own package,
so its Vitest suite and typecheck run there:

```bash
pnpm --filter @manabars/presenter test        # presenter (Vitest)
pnpm --filter @manabars/presenter typecheck   # presenter seam
```

The GJS layer (St/Clutter, the Cairo orb) and the port implementations are not
unit-tested — the presenter is the seam. They are verified by the AGENTS.md
render-and-compare visual workflow and by running the extension against real
credentials (spec #8, "Testing Decisions").
