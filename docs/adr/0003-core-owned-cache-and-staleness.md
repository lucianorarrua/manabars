# ADR 0003 — Core owns caching and staleness; platform drives the heartbeat

- Status: Accepted
- Date: 2026-07-09

## Context

The project philosophy is a **fat core, thin UI**: as much logic as possible in
the reusable core, with each platform UI a thin presentation consumer. The
question was who owns caching and the "stale data" concept — the core, or each
platform UI.

Two constraints frame it:

- The sidecar (Windows/macOS delivery) is **not resident**: it runs once per poll
  and exits, so it cannot hold in-memory state or a timer between polls.
- The polling floor is **300s** (rate-limit avoidance).

## Decision

**The core owns fetching, normalization, pace, caching, and staleness.** It
exposes a single one-shot operation (`getSnapshot(...)`): fetch fresh; on failure,
fall back to the last cached good data and mark it stale; persist the cache.

- A new **`CacheStore` port** (get/set by key, disk-backed) lets the cache survive
  between sidecar invocations. Added to the existing ports (FileSystem, HttpClient,
  Clock, SettingsStore, Logger).
- The core is **one-shot** on all platforms; the **platform provides only the
  heartbeat** (a native timer that calls the core / spawns the sidecar every N
  seconds). This is not business logic in the UI — just "call every N minutes" —
  and it keeps a single core model across in-process (GNOME) and sidecar (Win/Mac)
  delivery.
- **Lazy polling** is expressed through the core API: the platform passes which
  providers to force-refresh (`getSnapshot({ refresh: ["anthropic"] })`); the core
  returns the rest from cache. The UI only decides *who is visible*; the mechanics
  live in the core.

## Contract impact

`ProviderUsage` gains two fields so the UI can render freshness:

- **`stale: boolean`** — the items are cached fallback because the latest fetch
  failed.
- **`fetchedAt: string`** (ISO) — when these items were actually fetched.

Derivation rules in the core:

- Fetch OK → `stale: false`, `fetchedAt = now`, `status` from the data.
- Fetch fails, cache exists → cached items, `stale: true`, `fetchedAt = cache
  time`, `error` set; `status` reflects the health of the cached data (not
  "error").
- Fetch fails, no cache → `status: "error"`, `stale: false`, `items: []`, `error`
  set.

`UsageSnapshot.generatedAt` is still "when the core built this snapshot"; a
provider's `fetchedAt` may be older. The UI shows "5 min ago" by comparing them.
Extends the contract in ADR 0001.

## Alternatives rejected

- **Pure core, platform caches:** keeps the core a pure function, but each of the
  three platforms reimplements the stale-fallback logic. Rejected in favor of the
  fat-core philosophy — one implementation, identical behavior everywhere.

## Consequences

- The core is no longer a pure function; it does I/O through the `CacheStore` port.
  It stays fully testable via a mocked port.
- Cache is disk-backed in both delivery modes, so GNOME and the sidecar behave
  identically.
