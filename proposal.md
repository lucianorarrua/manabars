# Technical proposal — ManaBars

> Status: **design draft** · No implementation yet.
> Last updated: 2026-07-02

## 1. Context and motivation

I want to see, without opening the browser, **how much I have consumed of my AI plans** (Claude and
Codex) directly from the desktop, in real time. Each provider is represented as a
**mana bar** that drains as I use up my quota.

The reference project, [wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar), solves it
as a GNOME Shell extension in GJS, but **it mixes business logic with the GNOME UI**.
`ManaBars` takes the same idea and the same authentication mechanisms, but with an
architecture designed to **reuse the logic** across several operating systems while keeping a
**native, efficient UI per platform**.

## 2. Goals and non-goals

**Goals**
- An **efficient** widget, designed to be **resident all day long** (low RAM/CPU usage when idle).
- **Reusable core** across platforms, with a stable data contract.
- **Native UI per platform**, starting with **GNOME 50 (Linux)** as the MVP.
- Support **Claude (Anthropic)** and **Codex (OpenAI)** using the **local OAuth credentials**
  that the official CLIs already generate (the same mechanism as `ai-usagebar`).
- A **personal** tool, with a focus on privacy: credentials never leave the machine.

**Non-goals (for now)**
- It is not a cloud service and has no backend of its own.
- It does not implement its own login: it reuses credentials already present on disk.
- It does not aim to support every provider from the reference repo; only Claude and Codex.
- The current HTML mockups are not reused as code (see §10).

## 3. Design principles

1. **The widget is resident → efficiency rules.** The part that runs 24/7 must be as
   lightweight as possible; the heavy work (auth, network) is transient.
2. **Reuse comes from a stable contract, not from sharing a language.** A core is
   reusable if it exposes a clear interface (import in the same language, or JSON via a sidecar
   process), not by forcing the same stack across the whole project.
3. **Pure core, with no platform dependencies.** Everything that touches the system goes through
   ports (interfaces) that each platform implements with its native technology (hexagonal architecture).
4. **Native UI per platform.** Each OS uses its most efficient and idiomatic toolkit.
5. **Security by design.** Only the core touches credentials and tokens; the UIs only see
   already-normalized usage data.

## 4. The architecture decision and its rationale

### 4.1. The constraint that orders everything

A **GNOME Shell 50 extension must be written in GJS** (JavaScript inside the
GNOME Shell process). You cannot embed Electron/Tauri/Node in the GNOME panel. Moreover,
extensions.gnome.org **rejects precompiled binaries**.

**Consequence:** the language GNOME consumes natively and frictionlessly is **JavaScript**.
That is why the core is written in **TypeScript** (compiled to ESM): GNOME imports it directly, with no
binaries; and for the native Windows/macOS apps, that same core is compiled to a **sidecar
executable** that emits JSON.

> If GNOME were not in play, Rust would be an ideal core. But since the GNOME native widget
> is JS, TypeScript is the sweet spot. Performance is not a problem: the core only reads a
> local JSON and hits a couple of endpoints.

### 4.2. Dual exposure of the core

```
                    @manabars/core  (TypeScript · pure logic + ports)
                    oauth · providers · UsageSnapshot
                   ┌──────────────┴───────────────┐
        import ESM │                               │ compiled to a single binary
        (native)   ▼                               ▼  (sidecar → emits JSON)
              GNOME (GJS)                  ┌────────┴────────┐
              St + libadwaita        Windows (WPF/C#)    macOS (SwiftUI)
              imports the core        spawns the binary   spawns the binary
```

- **GNOME** imports the core as an ESM module (no binary → suitable for extensions.gnome.org).
- **Windows/macOS** run the core as a **sidecar** (compiled with `bun build --compile` or
  `deno compile`) and consume the `UsageSnapshot` as JSON. The sidecar **is not resident**: it
  runs on each *poll* and exits, so its footprint is negligible.

### 4.3. Ports (what the core needs from the system)

| Port | Purpose | GNOME (GJS) | Win/Mac (sidecar) |
|---|---|---|---|
| `FileSystem` | read/rewrite credentials | `Gio.File` | `node:fs`/sidecar runtime |
| `HttpClient` | GET to usage endpoints with Bearer | `libsoup` (Soup) | `fetch`/sidecar runtime |
| `Clock`/`Scheduler` | polling + token expiration | `GLib.timeout_add` | runtime timers |
| `SettingsStore` | config (paths, interval, providers) | `GSettings`/gschema | native file/registry |
| `CacheStore` | last good snapshot per provider (fallback + staleness) | `Gio`/file | file in cache dir |
| `Logger` | logs without leaking tokens | `console`/journal | stderr |

## 5. The contract: `UsageSnapshot`

It is **the normalized model that all UIs render** and the only thing the core exposes outward.
Instead of fixed fields per window (`session`/`weekly`/…), it is a **generic list of items**
(`kind` open): each provider fills in the items it has, and the UI renders only what is present.
Each `UsageItem` is **one mana bar**. A single interface covers both percentages and amounts
(credits, messages) via `display` + `used/limit/unit`.

```ts
type Pace = {
  state: 'ahead' | 'on-track' | 'behind'
  deltaPct: number
}

type UsageItem = {
  id: string               // stable list key, e.g. "anthropic:weekly:sonnet"
  kind: string             // open discriminator: "session" | "weekly" | "credits" | ...
  label: string            // "Weekly · Sonnet"
  model?: string | null    // "claude-sonnet-4-5"; null = aggregate
  scope?: string | null    // "code-review"; null = general
  display: 'percent' | 'amount'
  usedPct: number | null   // 0–100, fills the bar; null only for items without a cap
  used?: number | null     // amount consumed (display: "amount")
  limit?: number | null    // cap; null = no cap
  unit?: string | null     // "USD" | "credits" | "messages" | ...
  resetsAt: string | null  // ISO 8601
  windowSeconds?: number | null // window duration; null if the item has no window
  status: 'ok' | 'warn' | 'exhausted'
  pace?: Pace | null        // computed by the core
}

type ProviderUsage = {
  provider: string         // "anthropic" | "openai"
  label: string            // "Claude", "Codex"
  plan: string | null      // "Pro 5x", "ChatGPT Plus"
  items: UsageItem[]
  status: 'ok' | 'warn' | 'exhausted' | 'error'  // roll-up: worst item, or "error"
  stale: boolean           // items are fallback cache (last fetch failed)
  fetchedAt: string        // ISO 8601; when the items were actually fetched
  error?: string | null
}

type UsageSnapshot = {
  version: number          // contract version for JSON consumers (sidecar)
  generatedAt: string      // ISO 8601
  providers: ProviderUsage[]
}
```

> Contract **frozen**. The rationale, the field-by-field glossary, and the decisions that shaped it
> are in [`CONTEXT.md`](CONTEXT.md) and in the ADRs
> [`0001`](docs/adr/0001-usage-snapshot-contract.md),
> [`0003`](docs/adr/0003-core-owned-cache-and-staleness.md) and
> [`0005`](docs/adr/0005-core-public-api.md).

## 6. Authentication

The core does **not** implement login: it reuses credentials already present on disk and refreshes
them when they expire.

| Provider | Source | Notes |
|---|---|---|
| **Claude (Anthropic)** | `~/.claude/.credentials.json` | OAuth credentials. The expired access token is refreshed (decoding the JWT's `exp`) and the file is rewritten. Configurable path. |
| **Codex (OpenAI)** | `~/.codex/auth.json` | OAuth credentials from the Codex CLI (ChatGPT backend). Proactive refresh and file rewrite. Configurable path. |

> **Write-back:** on refresh, the core rewrites the token in the CLI's own file
> (atomic write), keeping it as the single source so as not to break the official CLI's login.
> Detail and risks in [ADR 0002](docs/adr/0002-credential-write-back.md).
> The usage endpoints are **undocumented and first-party** (see
> [ADR 0006](docs/adr/0006-undocumented-first-party-endpoints.md)).

- Credentials are **never** copied, logged, or transmitted anywhere except to the provider's own
  usage endpoint (HTTPS).
- **Only the core process** touches credentials and tokens; the UIs receive only the
  `UsageSnapshot`.
- No third-party telemetry or analytics.

## 7. Stack per platform

| Platform | UI (native/efficient) | Core consumption | Packaging |
|---|---|---|---|
| **GNOME 50** *(MVP)* | GJS + **St/Clutter** (panel) + **GTK4/libadwaita** (preferences) | direct **ESM import** | `gnome-extensions pack` → `.zip` in `~/.local/share/gnome-shell/extensions` (or e.g.o) |
| **macOS** | **SwiftUI** `MenuBarExtra` (menubar) | **sidecar** (spawns binary, reads JSON) | `.app`/`.dmg` (personal use: ad-hoc signing) |
| **Windows 11** | **WPF (.NET) + WPF-UI (Fluent) + H.NotifyIcon** | **sidecar** (spawns binary, reads JSON) | `.msi`/`.exe`, self-contained/trimmed, autostart in the tray |

### 7.1. Why WPF and not WinUI 3 on Windows?

For a resident tray widget, **WinUI 3 is the "modern/strategic" choice but not the most
efficient**: it has no native tray (forcing `H.NotifyIcon`), depends on the Windows App SDK runtime,
packages with MSIX, and has higher startup/RAM when idle. **WPF + WPF-UI** gives the Win11 Fluent
look with much better efficiency and productivity. Alternatives: **WinForms** (the lightest
`NotifyIcon` in C#, but a poor look) or **Rust `tray-icon`** (the minimal absolute footprint, no .NET
runtime) if one day efficiency were to matter more than development speed.

## 8. Alternatives considered

| Option | Reuse | Nativeness/efficiency | Effort | Decision |
|---|---|---|---|---|
| **A. TS core + native UI per OS** | Core yes; UI no | ★★★ (units–tens of MB) | High: 3 UIs in 3 languages | **Chosen** |
| **B. Rust core (sidecar) + native UI** | Core yes; UI no | ★★★ + smaller core | Very high: Rust and 3 UIs; GNOME must bundle a binary (breaks e.g.o) | Discarded: complexity with no real benefit (the core is not CPU-bound) |
| **C. TS core + Tauri on Win/Mac** | Core **and** UI (Win=Mac) | ★★ (webview ~40–80 MB) | Low: one language | **Fallback** if maintaining 3 UIs turns out to be too much |
| Electron on Win/Mac | Core and UI | ★ (~120–150 MB idle) | Low | Discarded: too heavy for a resident widget |

> The UI is **decoupled from the core**, so switching from A to C (or mixing) does not affect the
> design of the core. That is precisely the point of the `UsageSnapshot` contract.

## 9. Efficiency considerations

Since the widget is resident 24/7, what matters is the **idle RAM** of the resident part:

- Native (SwiftUI menubar / WPF / GJS panel): **units to tens of MB**.
- Tauri (OS webview): ~40–80 MB.
- Electron: ~120–150 MB → discarded.
- **Core sidecar**: not resident; it runs on each *poll* (every N minutes) and exits → transient
  and negligible footprint.
- Lazy polling: refresh more frequently only the visible/active provider; the rest use
  cache (just as `ai-usagebar` does).

## 10. The current mockups

There are `packages/platforms/<os>/design/mockup.html` for each platform. They are **visual
reference only** (layout, hierarchy, bar states, texts like *"42% · 3h12m"* or *"por encima del
ritmo · +11%"*). **They carry technical debt and are NOT reused as code**: each UI is rebuilt
from scratch respecting the design they define.

## 11. Monorepo structure

```
manabars/
├── proposal.md              # this document
├── packages/
│   ├── core/                # pure TS + ports (0 platform deps)
│   │   └── src/
│   │       ├── oauth/       # anthropic · openai · jwt (read/refresh/rewrite)
│   │       └── providers/   # adapter · fetch · parser → UsageSnapshot
│   └── platforms/
│       ├── gnome/           # GJS extension (St + libadwaita) — MVP
│       │   └── design/      # mockup.html (reference)
│       ├── windows/         # WPF/C# app + core sidecar
│       │   └── design/
│       └── macos/           # SwiftUI app + core sidecar
│           └── design/
└── docs/
```

**Planned tooling:** pnpm workspaces + TypeScript project references; core build with
`tsc`/`esbuild` (ESM) and `bun build --compile`/`deno compile` (sidecar); **Vitest** for core tests
(pure logic, highly testable, with mocked ports); GitHub Actions with a matrix
(`ubuntu` → GNOME zip, `windows-latest` → msi, `macos-latest` → dmg).

## 12. Phased roadmap

1. **Contract + core (Claude, Codex)**
   - [ ] Freeze `UsageSnapshot` against the mockups.
   - [ ] `oauth`: read, decode `exp`, refresh and rewrite credentials.
   - [ ] `providers`: fetch + parser → normalized snapshot.
   - [ ] Core tests with mocked ports.
2. **GNOME 50 MVP**
   - [ ] GJS adapters (Gio/Soup/GLib/GSettings) + core import.
   - [ ] Panel in St + preferences in libadwaita, following the mockup.
   - [ ] `.zip` packaging.
3. **Windows 11**
   - [ ] Compile the core as a sidecar.
   - [ ] WPF + WPF-UI + H.NotifyIcon UI consuming the sidecar.
   - [ ] `.msi` + autostart.
4. **macOS**
   - [ ] SwiftUI `MenuBarExtra` UI consuming the sidecar.
   - [ ] `.dmg`.

## 13. Open questions

- ~~Endpoints and the exact response shape of each provider~~ → **resolved** (research
  from `ai-usagebar`): Claude `GET /api/oauth/usage` + beta header; OpenAI
  `chatgpt.com/backend-api/wham/usage`.
- ~~`resetAt` format and *pace* calculation~~ → **resolved**: ISO 8601; stateless pace
  (used vs. fraction of the window elapsed, ±5% tolerance).
- ~~Sidecar config mechanism~~ → **resolved**: CLI flags + env, JSON on stdout
  (see [ADR 0004](docs/adr/0004-platform-delivery.md)).
- **Open:** signing/notarization on macOS and Windows if it were distributed beyond personal
  use (outside the GNOME MVP).

## Credits

Based on the idea and authentication mechanisms of
[wilfison/ai-usagebar](https://github.com/wilfison/ai-usagebar).
