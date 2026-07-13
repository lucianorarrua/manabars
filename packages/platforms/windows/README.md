# ManaBars — Windows

The Windows 11 app: a tray **mana orb** + a Fluent flyout, rendering the sidecar's
`view`. Built on the language-agnostic JSON sidecar seam (ADR 0004): C# spawns the
bundled [`@manabars/sidecar`](../../sidecar) executable, reads its
`{ version, snapshot, view }` envelope, and paints it — the app implements **no**
core ports.

## Layering

- **`src/ManaBars.Client`** (this, ticket #27) — the sidecar-facing layer, with
  **no UI and no Windows dependency**. It targets plain `net8.0` (not
  `net8.0-windows`) so it builds and unit-tests on any OS. It owns:
  - `Contract.cs` / `View.cs` / `Envelope.cs` — the `{ version, snapshot, view }`
    records (the raw `UsageSnapshot` and the presenter's `WidgetView`).
  - `EnvelopeParser` — stdout → a typed `SidecarOutcome`, mapping every failure
    (empty, malformed JSON, unsupported version, incomplete envelope) to a typed
    `SidecarError` instead of throwing.
  - `SidecarClient` + `ISidecarRunner` — run the sidecar through an **injected
    process boundary** (so tests never spawn a real process) and apply the
    exit-code contract (non-zero = catastrophic; exit 0 → parse).
  - `SidecarOptions` + `SidecarArgumentBuilder` — the config → CLI-flags/env
    invocation (API keys via env only).
  - `LiveTime` — reset countdowns and freshness re-formatted **live** from the
    snapshot timestamps, reproducing the presenter's `format.ts` exactly (the
    resident UI can't use the sidecar's snapshot-time strings, which go stale).
- **`src/ManaBars.App`** (ticket #28/#29) — the WPF + WPF-UI + H.NotifyIcon app
  that references `ManaBars.Client` and adds the tray orb, flyout, settings,
  theming and autostart. WPF is Windows-only, so that project targets
  `net8.0-windows` and builds/renders on Windows. It renders `view` verbatim, draws
  the mana orb (tray icon + header orbs) from `OrbRenderer`, and keeps
  countdowns/freshness live via `LiveTime`. It bundles the sidecar executable next
  to itself on build (when `packages/sidecar/dist` has been built).

## Build & test

Requires the .NET 8 SDK. The client layer and its tests are cross-platform:

```bash
dotnet test packages/platforms/windows/ManaBars.sln
```

The tests inject a fake `ISidecarRunner` and parse **authentic** envelopes captured
from the real sidecar binary (`test/ManaBars.Client.Tests/Fixtures/*.json`), so the
C# parsing and live-time formatting are verified against actual sidecar output with
no process spawn.

### Running the app (Windows)

The WPF app needs the bundled sidecar; build it first (see
[`../../sidecar`](../../sidecar)), then run the app — it drops to the tray:

```powershell
dotnet run --project src/ManaBars.App/ManaBars.App.csproj
```

Right-click the tray icon for **Refresh all**, **Settings…** (the Win11-style
settings window: principal provider, panel label, orb window, poll interval,
theme, language, autostart, and per-provider on/off + credential-path overrides) and
**Exit**. Settings persist to `%APPDATA%\ManaBars\settings.json` and apply live;
theme `auto` follows the Windows theme at runtime. Autostart uses the per-user
`Run` key.

Dev-only flags (AGENTS.md render-and-compare + headless checks), without the tray:

```powershell
# Flyout (both themes) from a canned envelope → PNGs
dotnet run --project src/ManaBars.App/ManaBars.App.csproj -- --render src/ManaBars.App/dev/mockup-fixture.json <outDir>
# Settings window (both themes) → PNGs
dotnet run --project src/ManaBars.App/ManaBars.App.csproj -- --render-settings <outDir>
# Headless checks for settings persistence, autostart, and config building
dotnet run --project src/ManaBars.App/ManaBars.App.csproj -- --selftest <reportFile>
```

## UI fidelity

The visible app (#28/#29) must reproduce `design/mockup.html` — see
[AGENTS.md](../../../AGENTS.md) (render-and-compare).
