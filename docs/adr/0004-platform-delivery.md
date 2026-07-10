# ADR 0004 — Platform delivery: native UIs over a JSON sidecar seam

- Status: Accepted (tentative direction for Windows/macOS; final call at
  implementation time)
- Date: 2026-07-09

## Context

GNOME is the MVP and its UI must be GJS (forced by extensions.gnome.org, which
also rejects binaries). The open question was the Windows/macOS UI technology and
how each consumes the core.

Key facts:

- The core reads local credential files, so it needs OS filesystem access. Any
  non-GJS host — a native C#/Swift app *or* a sandboxed Tauri webview — cannot run
  the JS core with file access directly. So **the core is delivered as a sidecar**
  (compiled to a single executable, emits JSON, exits) for every non-GNOME target
  regardless of UI choice. Electron could run it in-process but is too heavy
  (~120–150 MB resident).
- The realistic UI choices for Win/Mac are therefore: two native UIs (WPF +
  SwiftUI), one shared web UI (Tauri), or one shared C# UI (Avalonia).

## Decision

**Native UI per platform, over a language-agnostic JSON sidecar seam.**

- **GNOME (MVP):** GJS + St/Clutter (panel) + GTK4/libadwaita (prefs); imports the
  core as an ESM module directly.
- **Windows:** WPF (.NET) + WPF-UI (Fluent) + H.NotifyIcon.
- **macOS:** SwiftUI `MenuBarExtra`.
- Windows/macOS consume the core as a **sidecar** built with `bun build --compile`
  / `deno compile`, bundled into the installer.

Rationale: native gives the best per-OS polish and the lowest resident RAM (this
is a 24/7 widget). Crucially, the JSON-over-stdout contract is a **clean,
language-agnostic boundary**: independent developers can own each native UI in its
idiomatic stack without touching the core. The maintainer owns the core + GNOME;
Win/Mac UIs can be built and maintained separately.

### Sidecar invocation contract

- **Input (config):** CLI flags + environment variables — credential paths, cache
  directory, providers, and which providers to force-refresh
  (e.g. `--refresh anthropic`).
- **Output:** exactly one `UsageSnapshot` JSON on **stdout**. Nothing else on
  stdout.
- **Logs / diagnostics:** **stderr** only, so stdout always parses cleanly.
- **Exit code:** `0` = a snapshot was produced (even if a provider inside has
  `status: "error"`); non-zero = catastrophic failure (no snapshot at all).

### Port implementations: two sets, not three

- **GNOME:** ports in GJS (Gio, Soup, GLib, GSettings).
- **Windows + macOS:** ports provided by the **sidecar's own runtime** (Bun/Deno:
  fs, fetch, timers, cache dir) — the same set for both. C#/Swift implement **no**
  ports; they only spawn the sidecar, pass config, and parse the JSON.

## Alternatives rejected

- **Tauri (one shared web UI + core sidecar):** one UI codebase for Win+Mac and
  reuse of web skills / the HTML mockups, at ~50–80 MB resident. Rejected in favor
  of native polish and minimal RAM, and because the JSON seam already lets
  separate devs own each native UI. Kept as the fallback if maintaining two native
  UIs proves too costly.
- **Electron:** ~120–150 MB resident — too heavy for a resident widget.
- **Avalonia (one shared C# UI):** lighter than a webview, but a new language,
  less idiomatic on macOS than SwiftUI, and a weaker menubar ecosystem.

## Consequences

- Two more UI codebases in two more languages (C#, Swift) and two more packaging
  pipelines. Accepted: the JSON seam contains the blast radius, and UIs can be
  owned independently.
- The core/sidecar boundary must stay strict: stdout is data-only; config is
  passed in, never discovered by the sidecar itself beyond the given paths.
