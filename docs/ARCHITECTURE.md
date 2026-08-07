# Architecture

A quick map for contributors: what the pieces are, how they talk to each other,
and why the project is shaped this way. For the reasoning behind each decision,
see the [ADRs](adr/) — they are linked throughout.

## The idea in one paragraph

ManaBars shows the usage of your AI subscription plans (Claude, Codex, Copilot,
Gemini, OpenRouter, z.ai, Cursor) as "mana bars" on your desktop. The guiding
principle is a **fat core, thin UI**: everything that can be shared — auth,
fetching, parsing, caching, even the display logic — lives in reusable
TypeScript packages, and each platform (GNOME, Windows, macOS) only contributes
a thin native rendering layer.

## Components

```mermaid
flowchart TB
    subgraph UIs["Platform UIs (thin, render only)"]
        GNOME["GNOME extension<br/>(GJS)"]
        WPF["Windows app<br/>(C# / WPF)"]
        MAC["macOS app<br/>(SwiftUI, planned)"]
    end

    subgraph Shared["Shared TypeScript packages"]
        SIDECAR["sidecar<br/>one-shot executable<br/>emits { version, snapshot, view }"]
        PRESENTER["presenter<br/>UsageSnapshot → ViewModel"]
        CORE["core<br/>oauth · vendors · cache · pace"]
    end

    APIS["Provider usage APIs (HTTPS)"]

    GNOME -- "ESM import" --> PRESENTER
    GNOME -- "ESM import" --> CORE
    WPF -- "spawn + parse stdout" --> SIDECAR
    MAC -. "spawn + parse stdout" .-> SIDECAR
    SIDECAR --> PRESENTER
    SIDECAR --> CORE
    CORE --> APIS
```

GNOME imports the shared packages in-process because it runs on JS (GJS); the
others aren't JS, so they consume the same logic through the sidecar's JSON
envelope.

| Package | Path | What it does | Tests |
|---------|------|--------------|-------|
| **core** | `packages/core` | Reads CLI credentials, refreshes OAuth tokens, calls each provider's usage endpoint, normalizes the response into a `UsageSnapshot`, computes pace, owns the disk cache and staleness. Knows nothing about UI. | Vitest |
| **presenter** | `packages/presenter` | Pure display logic: maps `(UsageSnapshot, uiConfig) → ViewModel` — severity tiers, fill percents, labels, which items to show. Owns a typed `en`/`es` message catalog (`messages.ts`) keyed by `uiConfig.locale`, English by default. Data, not widgets. | Vitest |
| **sidecar** | `packages/sidecar` | core + presenter compiled into one executable (`bun build --compile`). Runs once per poll: prints the `{ version, snapshot, view }` envelope on stdout and exits. This is how non-JS platforms consume the shared logic. | Vitest |
| **GNOME** | `packages/platforms/gnome` | GNOME Shell 50 extension (GJS). Imports core + presenter directly as ESM (bundled with esbuild) and renders the `ViewModel`. | visual, vs. `design/mockup.html` |
| **Windows** | `packages/platforms/windows` | `ManaBars.Client` (C#/net8.0, cross-platform): spawns the sidecar, parses the envelope, formats live countdowns. `ManaBars.App` (WPF, Windows-only): tray orb + flyout + settings. | xUnit (client) / visual (app) |
| **macOS** | `packages/platforms/macos` | Planned. SwiftUI `MenuBarExtra` over the same sidecar. Design mockup exists. | — |

Each platform folder also carries a `design/mockup.html` — a self-contained HTML
file that is the **visual source of truth** the native UI must match.

## Data flow

One poll, end to end:

```mermaid
sequenceDiagram
    participant UI as Platform UI (heartbeat timer)
    participant Core as core.getSnapshot()
    participant Vendor as Provider adapter
    participant API as Provider usage API
    participant Pres as presenter

    UI->>Core: poll (every N seconds, min 300s)
    Core->>Vendor: for each enabled provider
    Vendor->>Vendor: read CLI credentials, refresh token if expired<br/>(write-back atomically — ADR 0002)
    Vendor->>API: GET usage
    API-->>Vendor: raw JSON
    Vendor-->>Core: normalized UsageItems
    Note over Core: on failure: fall back to disk cache,<br/>mark provider stale (ADR 0003)
    Core-->>Pres: UsageSnapshot
    Pres-->>UI: ViewModel (severity, fill %, labels)
    UI->>UI: render, format live countdowns locally
```

Key properties of this flow:

- **The core is one-shot.** Each call to `getSnapshot()` does everything —
  refresh, fetch, cache, pace — and returns. The platform only provides the
  heartbeat (a native timer). This keeps one model across in-process (GNOME)
  and sidecar (Windows/macOS) delivery ([ADR 0003](adr/0003-core-owned-cache-and-staleness.md)).
- **Failures degrade, never crash.** A broken provider becomes
  `status: "error"` plus the last cached data marked `stale`; the widget keeps
  running ([ADR 0003](adr/0003-core-owned-cache-and-staleness.md),
  [ADR 0006](adr/0006-undocumented-first-party-endpoints.md)).
- **UIs never compute display values.** All of that lives in the presenter,
  written and tested once. The only thing a UI computes is time-relative text
  ("resets in 2h 27m") from raw timestamps, because the non-resident sidecar
  can't keep those current ([ADR 0007](adr/0007-shared-presenter-and-sidecar-envelope.md)).
  A UI that re-derives those strings mirrors the presenter's message catalog for
  its own locale — Windows' `LiveTimeCatalog` mirrors the live-tick subset of the
  presenter keys, drift-guarded by a key-parity test against the committed
  `packages/presenter/messages.keys.json` manifest.

## The two seams

The architecture rests on two stable contracts. Most changes should not need to
touch them.

**1. `UsageSnapshot` — core's output** ([ADR 0001](adr/0001-usage-snapshot-contract.md))

A generic, normalized list of `UsageItem`s (one item = one mana bar), with an
open `kind` discriminator plus optional `model`/`scope`. Any new dimension a
provider exposes is just another item — no schema change. Percentages and
absolute amounts (credits) share one item shape via a `display` flag. Pace and
window durations are resolved in the core so UIs never recompute them. A
`version` integer guards the JSON boundary. `CONTEXT.md` at the repo root has
the field-by-field glossary.

**2. The sidecar envelope — the platform seam** ([ADR 0004](adr/0004-platform-delivery.md), [ADR 0007](adr/0007-shared-presenter-and-sidecar-envelope.md))

For non-JS platforms, the shared logic is delivered as a compiled executable
with a strict, language-agnostic invocation contract:

- **Input:** CLI flags + env vars (credential paths, cache dir, providers,
  `--refresh <provider>`, `--locale <bcp47>` / `MANABARS_LOCALE`).
- **stdout:** exactly one JSON envelope `{ version, locale, snapshot, view }` —
  nothing else. `view` is the presenter's `ViewModel` (what native UIs render);
  `locale` is the resolved language the `view` was rendered in (English by
  default), which a client re-uses so its live-tick strings match the baked
  view; `snapshot` is the raw data, included for future needs.
- **stderr:** logs and diagnostics only, so stdout always parses.
- **Exit code:** `0` = a snapshot was produced (even with failing providers
  inside); non-zero = catastrophic failure.

This seam is what lets independent developers own each native UI in its
idiomatic stack (WPF, SwiftUI) without touching the core.

## Inside the core

```
packages/core/src/
├── oauth/      # credential reading + token refresh (anthropic, openai, google, jwt)
└── vendors/    # one adapter per provider: adapter · fetch · parser
```

- **Ports, injected.** The core never touches the OS directly: filesystem,
  HTTP, clock, cache, settings, and logging are **ports** passed into
  `createManabars({ ports, config })` ([ADR 0005](adr/0005-core-public-api.md)).
  There are exactly two port implementations: GJS (Gio/Soup/GLib) for GNOME,
  and the sidecar's own runtime (Bun) for everyone else. This is also what
  makes the core fully testable with mocks.
- **One adapter per provider.** Everything provider-specific — endpoint, auth
  quirks, response parsing — is isolated in its vendor adapter. These endpoints
  are mostly private/undocumented first-party APIs (an accepted risk,
  [ADR 0006](adr/0006-undocumented-first-party-endpoints.md)), so isolating
  them keeps a breakage localized and cheap to patch.
- **Credentials are reused, never owned.** ManaBars has no login of its own: it
  reads the OAuth credentials the official CLIs already keep on disk, refreshes
  proactively, and writes rotated tokens back atomically so the CLI keeps
  working ([ADR 0002](adr/0002-credential-write-back.md)). Credentials never
  leave the machine except to the provider's own endpoints.

## Distribution

The same "fat core, thin UI" split decides what a *shipped* unit looks like: GNOME
bundles the shared logic in-process, so its artifact is the extension zip; Windows
consumes the logic through the sidecar, so the sidecar executable travels inside the
app bundle. There is no single build host either — WPF needs Windows,
`glib-compile-schemas` needs Linux.

```mermaid
flowchart LR
    TAG["git tag vX.Y.Z"] --> STAMP["stamp-version.mjs<br/>the only version source"]
    STAMP --> L["ubuntu-latest<br/>core → gnome build"]
    STAMP --> W["windows-latest<br/>core → sidecar → dotnet publish"]
    L --> ZIP["…shell-extension.zip"]
    W --> PZIP["ManaBars-vX.Y.Z-win-x64.zip"]
    W --> EXE["ManaBars-Setup-vX.Y.Z.exe"]
    ZIP --> REL["GitHub release<br/>+ SHA256SUMS.txt"]
    PZIP --> REL
    EXE --> REL
```

Cutting a release is pushing a tag; `.github/workflows/release.yml` does the rest,
and `.github/workflows/ci.yml` gates every push and PR beforehand so the tag is never
the first build attempt. The artifacts are unsigned and macOS ships nothing until
#24/#30-#32 land — see [ADR 0008](adr/0008-release-artifacts.md) for why each
artifact has the shape it does.

## Why this shape — the rules of thumb

When contributing, these are the invariants to preserve:

1. **Logic flows downward.** If something could be needed by more than one
   platform, it belongs in `core` (domain) or `presenter` (display) — never in
   a platform package. Platform code should read like "spawn/call, then paint".
2. **Contracts are additive.** Extend `UsageSnapshot`/`ViewModel` with optional
   fields and new `kind`s; avoid breaking changes — three UIs in three
   languages depend on them.
3. **Fail soft per provider.** No provider error may take down the widget.
4. **Pure logic gets automated tests; native rendering is verified visually**
   against `design/mockup.html`.

## Where to go next

- [`proposal.md`](../proposal.md) — the original technical proposal.
- [`CONTEXT.md`](../CONTEXT.md) — domain glossary (`UsageItem`, pace, windows…).
- [`docs/adr/`](adr/) — one ADR per decision, with alternatives and trade-offs.
- [`README.md`](../README.md) — provider table, build & install, dev workflow.
