# CONTEXT.md — Domain glossary

The shared vocabulary of ManaBars. Names here are load-bearing: use them in code,
docs, and conversation. UI and platform-specific terms live with their platform,
not here.

## Product

- **Mana bar** — the visual metaphor: one usage quota rendered as a bar that fills
  (or drains) as the quota is consumed. Each **UsageItem** maps to one mana bar.
- **Provider** — an AI vendor whose plan usage we track. MVP providers:
  `anthropic` (Claude) and `openai` (Codex). Modeled as an open string, not a
  closed enum, so new providers don't break the contract.

## The contract (`UsageSnapshot`)

The single normalized data structure the core produces and every platform UI
renders. The core does the work; the UI only paints. Rule: **the provider fills
the fields it has; the UI renders only what is present.**

- **UsageSnapshot** — top-level payload. Carries a `version` (guards the JSON /
  sidecar boundary against contract drift), a `generatedAt` timestamp, and the
  list of `providers`.
- **ProviderUsage** — one provider's normalized state: `provider`, display
  `label`, `plan` name, its list of `items`, a roll-up `status` (the worst of its
  items' statuses, or `error` when the fetch itself failed), `stale` (are the
  items cached fallback?), `fetchedAt` (when the items were actually fetched), and
  an optional `error`.
- **UsageItem** — one measured quota = one mana bar. The unit of the contract.
  A generic item (open `kind`), not a fixed named field, so any dimension a
  provider exposes flows through without a contract change. Fields:
  - **id** — stable list key (`"anthropic:weekly:sonnet"`); lets the UI key list
    rendering and animations across polls.
  - **label** — human-readable name for the bar (`"Weekly · Sonnet"`).
  - **kind** — open discriminator: `"session"`, `"weekly"`, `"credits"`, …
  - **model** — the specific model a quota applies to (`"claude-sonnet-4-5"`,
    `"claude-fable-5"`); `null` means an aggregate across models.
  - **scope** — an activity segment (`"code-review"`); `null` means general.
  - **display** — `"percent"` or `"amount"`: which readout the UI shows.
  - **usedPct** — 0–100, always drives the bar fill; `null` only for uncapped
    items (no limit → no percentage).
  - **used / limit / unit** — absolute quantities for `display: "amount"`
    (e.g. credits in `"USD"`, `"messages"`). `limit: null` = uncapped.
  - **resetsAt** — ISO 8601 instant the window resets; the UI formats it.
  - **windowSeconds** — length of the resetting window in seconds (the same
    duration the core uses for pace), so any UI can show a "ventana 5h / 7d"
    hint. `null` for items with no window (e.g. credits).
  - **status** — this item's health: `ok` / `warn` / `exhausted`.
  - **pace** — see below.

Credits are not a special case: a credit balance is just a `UsageItem` with
`display: "amount"` and `used`/`limit`/`unit` populated.

## Derived concepts

- **Pace** — a stateless hint answering "are you burning quota faster than the
  clock?". Computed from `usedPct` vs. the fraction of the window already elapsed
  (no history stored). `state` is `ahead` / `on-track` / `behind`; `deltaPct` is
  the gap in percentage points. Computed in the core so all platforms agree.
- **Window** — the resetting period a quota is measured over (rolling session
  ~5h, weekly, …). Its duration is needed to compute pace; some providers return
  it, others (Claude) imply it by window name and the core infers it.

## Core internals (platform-agnostic)

- **Adapter** — per-provider component that turns a raw provider response into
  normalized `UsageItem`s. One adapter per provider under `core/vendors/<provider>/`.
- **Parser** — the normalization step inside an adapter.
- **Core API** — the whole core is reached through two calls: `createManabars({
  ports, config })` (built once by the platform, injecting its ports + static
  config) and `getSnapshot({ refresh? })` (one-shot, called per poll). A deep
  module: minimal surface, everything else internal. See ADR 0005.
- **Port** — an interface the core needs from the host system (filesystem, HTTP,
  clock, settings, logger, and a `CacheStore` for last-good snapshots). Each
  platform implements the ports with its native tech (hexagonal architecture).
  The core has zero platform dependencies.
- **Heartbeat** — the "call the core every N seconds" timer. It lives in the
  platform (a non-resident sidecar cannot hold a timer); the core itself is
  one-shot (`getSnapshot`). The heartbeat is not business logic.

## Authentication

- **Credentials source of truth** — the official CLI's on-disk credential file
  (`~/.claude/.credentials.json`, `~/.codex/auth.json`). ManaBars reuses it; it
  does not implement its own login.
- **Write-back** — after a proactive token refresh, the core rewrites the
  refreshed tokens atomically into that same file, keeping it authoritative so
  the official CLI keeps working. See ADR 0002.

## Presentation

- **Presenter** — a shared, platform-agnostic module that maps `(UsageSnapshot,
  uiConfig) → ViewModel`. The single home of display logic (remaining, severity
  tier, a provider's worst status, which items, window labels, the collapsed
  summary). Pure data in, pure data out — no widgets. See ADR 0007.
- **ViewModel** — display-ready **data** (not UI): semantic severity tiers, fill
  percents (remaining), readouts, item lists, window labels, plus the raw
  timestamps so each UI formats live countdowns itself. Native UIs render it
  verbatim and never recompute it.
- **Sidecar envelope** — what the sidecar prints on stdout:
  `{ version, locale, snapshot, view }` — the raw `UsageSnapshot`, the resolved
  `ViewModel`, and the `locale` it was rendered in (echoed from `--locale`,
  English by default) so a client's live-tick strings match the baked view.

## Delivery

- **Platform adapter** — a per-OS/desktop layer that consumes the core and
  renders the UI. GNOME imports the core as an ESM module; Windows/macOS run it
  as a **sidecar**.
- **Sidecar** — the core + presenter compiled to a single executable that emits the
  `{ version, locale, snapshot, view }` envelope as JSON on each poll, then exits (not
  resident). Its invocation contract is a strict seam: config in via CLI flags +
  env, one JSON envelope out on stdout, logs on stderr, exit 0 = produced. See
  ADR 0004 and ADR 0007.
