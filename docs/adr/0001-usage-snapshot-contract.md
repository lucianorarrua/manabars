# ADR 0001 — The `UsageSnapshot` contract shape

- Status: Accepted
- Date: 2026-07-09

## Context

`UsageSnapshot` is the only thing the core exposes: the core produces it, the
sidecar serializes it to JSON, and all platform UIs (GNOME/GJS, Windows/C#,
macOS/Swift) render it. Its shape is therefore the root dependency of the whole
project.

Ground truth about what the real provider APIs return (verified against
`wilfison/ai-usagebar`, branch `main`):

- **Anthropic** `GET https://api.anthropic.com/api/oauth/usage` returns multiple
  windows — `five_hour` (session), `seven_day` (weekly), `seven_day_sonnet`
  (a model-specific weekly), and `extra_usage` (credits). Each window gives a
  `utilization` percent and a `resets_at` timestamp — **no absolute limits**.
  Plan name is **not** in the response; it is derived from the credentials file
  (`subscriptionType` + `rateLimitTier`, e.g. "Pro 5x").
- **OpenAI/Codex** `GET https://chatgpt.com/backend-api/wham/usage` returns
  `rate_limit.primary_window` (session), `secondary_window` (weekly),
  `code_review_rate_limit` (a scope-specific weekly), and `credits`
  (balance + message estimates, incl. an `unlimited` flag). Windows give
  `used_percent`, `reset_at`, and `limit_window_seconds`.
- Neither API exposes `daily` or `monthly` windows. The "extra" windows are not
  other granularities — they are the same weekly granularity **segmented by
  model or by activity scope**.
- Pace ("ahead/behind schedule") is a **stateless** calculation: usage percent
  vs. the elapsed fraction of the window. No history is persisted.

## Decision

Model usage as a **generic, normalized list of items**, filled by per-provider
adapters, rendered as-is by dumb UIs.

- The unit of the contract is **`UsageItem`** = one mana bar, with an **open
  `kind`** discriminator plus optional `model` and `scope`. Any dimension a
  provider exposes (per-model, per-activity) flows through as another item — no
  schema change, no breaking the JSON contract for the typed consumers.
- **One item shape covers both percentage windows and absolute quantities.**
  `usedPct` always drives the bar fill; a `display` flag (`"percent"` |
  `"amount"`) plus `used`/`limit`/`unit` cover credit balances and counts.
  `usedPct` is `null` only for uncapped items (`unlimited`). Credits are thus
  **not** a special case — just an item with `display: "amount"`.
- **Pace is computed in the core**, per item, and shipped resolved. The core
  knows the provider, so it can infer window duration where the API omits it
  (Claude). UIs never recompute it.
- Each windowed item also carries **`windowSeconds`** — the window's length in
  seconds, the same duration used for pace — so a UI can label the window
  ("ventana 5h / 7d") without re-deriving it. The Anthropic adapter fills it by
  inference (per window name); the Codex adapter reads `limit_window_seconds`.
  Items with no window (credits) carry `null`. Additive; the contract stays
  version 1.
- The **provider fills only the fields it has; the UI renders only what is
  present.**
- `UsageSnapshot` carries a **`version`** integer to guard the JSON/sidecar
  boundary against silent contract drift.

See `CONTEXT.md` for the field-by-field glossary and the current TypeScript shape.

## Alternatives rejected

- **Fixed named window fields** (`session?`, `daily?`, `weekly?`, `monthly?`, …):
  produces dead fields (no provider exposes daily/monthly today) and forces a
  breaking contract change — recompiling all three UIs — every time a provider
  adds a dimension.
- **Modeling every known window/credit shape explicitly now:** over-fits today's
  exact API responses and churns most when a provider changes its payload.
- **Each UI computes pace from raw window data:** triplicates the logic across
  TS/C#/Swift and invites cross-platform inconsistency.

## Consequences

- Typed consumers (C#/Swift) treat most item fields as optional/nullable and
  switch on `kind`/`display`. This is the accepted cost of a stable, extensible
  contract.
- The core owns window-duration inference and pace math — a place to test
  carefully with mocked ports.
