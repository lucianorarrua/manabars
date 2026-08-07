# ManaBars

Personal widget for monitoring the **usage of your AI plans** (Claude, Codex, Copilot,
Gemini, OpenRouter, z.ai and Cursor) directly from the desktop, in real time. Each
provider is a **mana bar**: you watch it drain
as you consume your quota. Inspired by
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar), but redesigned with a
reusable **cross-platform core** and a **separate UI per operating system / desktop**.

> Status: 🚧 In development. **GNOME 50 (Linux)** functional (orb + popup + preferences) with
> all 7 providers. **Windows 11** also functional: the **sidecar** (core + presenter as an
> executable), the **C# client layer** that consumes it, and the **WPF UI** (tray orb + flyout +
> settings/theme/autostart) are done. **macOS** still in design. All on the same core.

---

## Idea

I want to see, without opening the browser, how much I've consumed of my AI subscriptions
(plan limits, reset window, etc.). The reference project solves this as a
GNOME Shell extension, but it mixes business logic with the GNOME UI.

Here the goal is to separate responsibilities so the same widget can be packaged for several
environments without rewriting the logic:

- **Core** (platform-agnostic): authentication, token refresh, calls to the usage APIs,
  parsing and normalization of data. **It knows nothing about UI or about GNOME/Windows/Mac.**
- **Platform adapters**: each OS/desktop consumes the core and renders its own UI
  (already designed separately for each platform).

```
┌─────────────────────────────────────────────────────────┐
│                        Per-platform UI                   │
│   GNOME 50   │   Windows 11   │   macOS   │   (future)    │
└───────┬──────────────┬─────────────┬────────────┬────────┘
        │              │             │            │
        └──────────────┴──────┬──────┴────────────┘
                              ▼
                ┌───────────────────────────┐
                │           CORE            │
                │  oauth · vendors · parser │
                │    (no UI dependencies)   │
                └───────────────────────────┘
                              ▼
              Each provider's usage APIs (HTTPS)
```

## MVP scope

- **Providers:** started with Claude (Anthropic) and Codex (OpenAI) reusing the **same
  auth mechanisms** as `ai-usagebar` (local OAuth credentials of the official CLIs), and
  now also covers Copilot, Gemini, OpenRouter, z.ai and Cursor (see [Providers](#providers)).
- **Platform:** GNOME 50 first (functional). Then Windows 11 and, later on, macOS —
  all consuming the **same core**.

## Providers

The core does **not** implement its own login: each provider is an adapter that reuses
credentials already present on the machine and queries the vendor's usage endpoint
(internal, undocumented endpoints, unless noted otherwise — see
[ADR 0006](docs/adr/0006-undocumented-first-party-endpoints.md)). A broken provider
degrades to `error` + last cached data; it never brings down the widget.

| Provider | Status | Credentials | How it works |
|-----------|--------|--------------|---------------|
| **Claude (Anthropic)** | ✅ | `~/.claude/.credentials.json` (CLI OAuth) | Queries the usage endpoint with the CLI token. Session (~5h) and weekly windows, per model, in % used. Refresh + atomic write-back. |
| **Codex (OpenAI)** | ✅ | `~/.codex/auth.json` (CLI OAuth) | Queries the ChatGPT backend with `codex-cli` identity. Primary/secondary windows, code review and credits. Refresh + atomic write-back. |
| **Copilot (GitHub)** | ✅ | `~/.config/github-copilot/apps.json` (official sign-in OAuth, device flow) | Queries the entitlement endpoint (`copilot_internal/user`) with the sign-in token. Monthly pool of premium requests (used / included) as an amount, with reset date; unlimited dimensions with no fake bar. Plan (Free / Pro / Pro+ / Business). No refresh. |
| **Gemini (Google)** | ✅ | `~/.gemini/oauth_creds.json` (Gemini CLI OAuth) | Queries the Code Assist API (`retrieveUserQuota`) with the CLI token. Daily request quotas (aggregate and per model when the endpoint reports them) in % used, with reset and pace. Plan (Free / AI Pro / AI Ultra). Refresh + atomic write-back. |
| **OpenRouter** | ✅ | API key (config) | Credit balance in USD (used / limit), via a **public and documented** API (`/api/v1/auth/key`). No spend limit → uncapped, no fake percentage. No plan concept. |
| **z.ai (GLM)** | ✅ | API key (config) | GLM Coding Plan token windows (rolling 5h and weekly) in % used, with reset and pace, via an internal endpoint (`/api/monitor/usage/quota/limit`). Plan (Lite/Pro/Max). No refresh. |
| **Cursor** | ✅ | Browser session cookie (`cookies` port) | Reuses the `WorkosCursorSessionToken` cookie from cursor.com to query plan usage (included requests in % or spend in USD) with billing-cycle reset and tier (Hobby / Pro / Pro+ / Ultra), via internal endpoints (`/api/usage`, `/api/auth/stripe`). On GNOME the cookie is extracted from Chromium profiles (SQLite + v10/v11 decryption via keyring) and Firefox (plain SQLite). If there is no session, it degrades to `error` with an actionable message ("log in to cursor.com"). |

Credential paths and API keys are configurable.

> Credentials are **never** copied, logged or sent anywhere except to the provider's own
> usage endpoint. No telemetry.

## Repo structure

```
manabars/
├── packages/
│   ├── core/               # Reusable logic, no UI
│   │   └── src/
│   │       ├── oauth/      # token reading + refresh (anthropic, openai, google, jwt)
│   │       └── vendors/    # adapter · fetch · parser per provider
│   ├── presenter/          # pure (shared) presentation logic — Vitest
│   ├── sidecar/            # core + presenter → 1 executable emitting the envelope
│   │                       # { version, snapshot, view } (for the non-JS UIs) — Vitest
│   └── platforms/
│       ├── gnome/          # GNOME Shell 50 extension (GJS) — MVP
│       │   └── design/     # mockup.html — reference design to respect
│       ├── windows/        # Windows 11 app (WPF) + sidecar client layer
│       │   ├── src/        #   ManaBars.Client (C#/net8.0) + ManaBars.App (WPF, tray/flyout/settings)
│       │   ├── test/       #   xUnit (cross-platform)
│       │   └── design/     # mockup.html
│       └── macos/          # macOS app/widget
│           └── design/     # mockup.html
└── docs/
```

> Each platform's `design/mockup.html` is the **visual source of truth**: each UI's
> implementation must respect it. They are self-contained HTML, previewable in
> the browser.

The key to the design: everything that is **oauth + vendors (adapter/fetch/parser)** lives in `core`
and all the **presentation** logic in `presenter`. GNOME imports them as ESM modules;
Windows/macOS consume them as a **sidecar** — an executable that on each *poll* emits the
envelope `{ version, snapshot, view }` on stdout and exits, so the native UI (C#/Swift) just
paints it (see [ADR 0004](docs/adr/0004-platform-delivery.md) and
[ADR 0007](docs/adr/0007-shared-presenter-and-sidecar-envelope.md)). Each platform only
contributes the presentation layer.

## Install (from a release)

The quickest path: grab the artifact for your platform from
[Releases](https://github.com/lucianorarrua/manabars/releases) — no clone, no
toolchain. Everything is bundled ([ADR 0008](docs/adr/0008-release-artifacts.md)).

**GNOME 50 (Linux)** — `manabars@lucianorarrua.github.io.shell-extension.zip`:

```bash
gnome-extensions install --force manabars@lucianorarrua.github.io.shell-extension.zip
gnome-extensions enable manabars@lucianorarrua.github.io
```

Log out and back in (Wayland cannot reload the shell live); the orb appears in the
top bar. Requires GNOME Shell 50.

**Windows 11 (x64)** — either `ManaBars-Setup-<version>.exe` (per-user install, no
admin rights, Start-menu entry and uninstaller) or `ManaBars-<version>-win-x64.zip`
(portable: unzip and run `ManaBars.App.exe`). Both carry the .NET runtime and the
sidecar. The binaries are **not code-signed**, so SmartScreen asks for a
confirmation the first time: *More info → Run anyway*.

**macOS** — not yet; see [macOS](#macos) below.

Each release also ships `SHA256SUMS.txt` if you want to verify a download.

## Build and installation

Building from source is the contributor path — for just *using* ManaBars, see
[Install (from a release)](#install-from-a-release) above.

Common requirement: Node + `pnpm` (`pnpm install` once).

### GNOME

GJS does not resolve `node_modules` nor transpile TypeScript, so esbuild bundles
**core + presenter** inside `extension.js` / `prefs.js` (what the shell provides
—`gi://*`, `resource://*`, `cairo`— stays *external*).

```bash
pnpm --filter @manabars/core build      # the extension bundler reads the core's dist
pnpm --filter @manabars/gnome build     # → packages/platforms/gnome/dist-ext/
```

Install into the user's extensions directory and enable:

```bash
# symlink (recommended in dev: every rebuild is reflected automatically) …
ln -sfn "$PWD/packages/platforms/gnome/dist-ext" \
        ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io
# … or a copy, for a stable install:
# cp -r packages/platforms/gnome/dist-ext/. \
#       ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io/

gnome-extensions enable manabars@lucianorarrua.github.io
```

Restart the shell (log out and back in on Wayland) so it loads.

### Windows

Three layers: the **sidecar** (core + presenter compiled with `bun build --compile`), the
**C# client layer** (`ManaBars.Client`, `net8.0`) that spawns it, parses the envelope
`{ version, snapshot, view }` and formats the countdowns/freshness live, and the **WPF app**
(`ManaBars.App`: tray orb + Fluent flyout + settings/theme/autostart).

The app's `.csproj` copies the sidecar next to it in the build **only if it is already compiled**,
so order matters: first the core, then the sidecar, then the app.

```powershell
pnpm --filter @manabars/core build       # the sidecar bundles the core's dist
pnpm --filter @manabars/sidecar build    # → packages/sidecar/dist/manabars-sidecar.exe
dotnet build packages/platforms/windows/ManaBars.sln   # requires .NET 8 SDK
```

The app is **Windows only** (WPF does not compile/render on Linux); it is built on a Windows PC.

**Install / run.** For a quick dev run, it starts and goes straight to the system
tray:

```powershell
dotnet run --project packages/platforms/windows/src/ManaBars.App/ManaBars.App.csproj
```

For a stable installation, publish a self-contained binary (no need to have the SDK/runtime
installed) and run it from there:

```powershell
dotnet publish packages/platforms/windows/src/ManaBars.App/ManaBars.App.csproj `
  -c Release -r win-x64 --self-contained -o dist-app
./dist-app/ManaBars.App.exe             # launches the orb in the system tray
```

Right-click the tray icon → **Settings…** to choose providers (on/off + credential
paths), main provider, theme, poll interval and enable **autostart** (start
with the session, via the user's `Run` key). Settings are saved in
`%APPDATA%\ManaBars\settings.json` and applied live.

### macOS

Not yet implemented. The UI is in design
(`packages/platforms/macos/design/mockup.html`) and will consume the same core.

## Development

The pure logic has automated tests: the **core** (oauth · vendors · parser,
one provider per adapter) and the **presenter** (which decides "what to show"). The
native render of each platform is validated by eye against its `design/mockup.html`.

```bash
pnpm --filter @manabars/core test         # core: adapters + parsers (Vitest)
pnpm --filter @manabars/core typecheck
pnpm --filter @manabars/sidecar test      # sidecar: envelope + parseo de config + ports (Vitest)
```

### GNOME

Requires GNOME Shell 50 to test the UI (`gjs`, `glib-compile-schemas`,
`gnome-extensions` come with it) and the extension already compiled and installed
(see [Build → GNOME](#gnome)).

There is no web-style hot reload: GNOME Shell loads the JS **only once** per session
and, on Wayland, the shell cannot be restarted live. The real flow is **watch
(rebuild on save) + restart the shell**.

**Watch** — rebuilds `dist-ext/` on every save, with no side effects:

```bash
pnpm --filter @manabars/gnome dev
```

**Reload the shell** so it picks up the new code (pick one):

- **Real session (Wayland):** log out and back in. Then:
  ```bash
  gnome-extensions enable manabars@lucianorarrua.github.io
  gnome-extensions prefs  manabars@lucianorarrua.github.io
  ```
- **Isolated headless session**, without touching your desktop (GNOME 50 removed
  `--nested`; its replacement is a headless compositor with a virtual monitor):
  ```bash
  dbus-run-session -- gnome-shell --headless --virtual-monitor 1400x900
  ```

**Preview to image** — the headless session has no window and GNOME 50
blocks the screenshot API, so `preview` records a few seconds via
Screencast and extracts a frame to PNG (the *render-and-compare* flow from
[AGENTS.md](AGENTS.md)):

```bash
pnpm --filter @manabars/gnome preview:seed          # (opcional) datos de demo
OUT=/tmp/manabars.png pnpm --filter @manabars/gnome preview
```

`preview:seed` fills the core cache with a synthetic snapshot so the orb
paints **without credentials or network**; without it, the orb comes out empty until there is
real data from Claude/Codex. `preview` needs `gjs`, `gst-launch-1.0` and
`dbus-run-session`.

**Tests and typecheck** (do not require GNOME): GNOME's pure logic now lives in
the shared package [`@manabars/presenter`](packages/presenter), so its
Vitest suite and its typecheck run there:

```bash
pnpm --filter @manabars/presenter test        # presenter (Vitest)
pnpm --filter @manabars/presenter typecheck
```

Logs: `journalctl --user -f | grep -i manabars`. To remove the extension:
`gnome-extensions disable manabars@lucianorarrua.github.io`.

> **Gotcha — *safe mode*:** if the shell fails/crashes (or you force-kill it),
> GNOME enters *safe mode* and disables **all** user extensions. Watch out:
> `gnome-extensions enable …` adds your UUID to the list but does **not** turn off that
> global kill-switch, so `gnome-extensions show` keeps saying `Enabled: No`.
> Diagnosis and way out:
> ```bash
> gsettings get org.gnome.shell disable-user-extensions   # true = safe mode active
> gsettings set org.gnome.shell disable-user-extensions false   # re-enable extensions
> ```
> The trigger in a real session is the
> `org.gnome.Shell-disable-extensions.service` service (visible in `journalctl --user`).
> In the headless flow, the trigger is the file
> `gnome-shell-disable-extensions` left in `$XDG_RUNTIME_DIR`; delete it before
> relaunching with `rm -f "$XDG_RUNTIME_DIR/gnome-shell-disable-extensions"` (the `preview`
> script already does this).

### Windows

The **C# client layer** (`ManaBars.Client`, `net8.0` — not `-windows`) runs on any OS:
its xUnit tests inject the process boundary (no real spawn) and parse **real envelopes
captured from the sidecar**, so parsing and *live* formatting are verified. Requires the
.NET 8 SDK.

```bash
dotnet test packages/platforms/windows/ManaBars.sln
```

The **WPF UI** (tray orb + flyout, settings/theme/autostart) is Windows only and is validated by eye
against `design/mockup.html` on a Windows PC.

### macOS

Not yet implemented (see [Build → macOS](#macos)).

### Releasing

Every push and PR runs [CI](.github/workflows/ci.yml): typecheck, the Vitest suites,
the xUnit client tests and a GNOME build. Cutting a release is then just a tag:

```bash
git tag v0.2.1 && git push origin v0.2.1
```

[`release.yml`](.github/workflows/release.yml) builds the GNOME zip on Linux and the
Windows portable zip + installer on Windows, then publishes the release with
checksums and auto-generated notes. The tag is the **only** place a version is
declared — `scripts/stamp-version.mjs` derives GNOME's integer `version` /
`version-name` and the .NET `AssemblyVersion` from it, so nothing in the tree is
hand-bumped. To exercise the pipeline without publishing, run the workflow manually
(`workflow_dispatch`) with a version: it builds every artifact and creates no release.

## Design and decisions

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — architecture map for
  contributors (components, relationships and the idea behind the structure),
  with diagrams. **Start here if you want to contribute.** (In English.)
- [`proposal.md`](proposal.md) — technical proposal (architecture, stack, whys).
- [`CONTEXT.md`](CONTEXT.md) — domain glossary (shared vocabulary).
- [`docs/adr/`](docs/adr/) — architecture decisions (ADRs), one per decision.

## Roadmap

- [x] `core`: auth + refresh (Claude, Codex)
- [x] `core`: fetch + parsing of normalized usage
- [x] `core`: wave 2 providers (Copilot, Gemini, OpenRouter, z.ai, Cursor)
- [x] `presenter`: shared presentation logic (core + GNOME) extracted
- [x] GNOME 50 UI on the core (MVP)
- [x] `sidecar`: core + presenter → executable with envelope `{ version, snapshot, view }` (#26)
- [x] Windows: C# sidecar client layer — spawn + envelope parsing + live-time (#27)
- [x] Windows: WPF UI (tray orb + flyout, settings/theme/autostart) (#28/#29)
- [x] Release pipeline: CI + per-platform artifacts on a tag (GNOME zip, Windows installer/portable)
- [ ] Publish the extension on extensions.gnome.org
- [ ] Code-signed Windows binaries (no SmartScreen warning)
- [ ] macOS UI on the same core

## Credits

Based on the idea and auth mechanisms of
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar) (GNOME Shell extension).
