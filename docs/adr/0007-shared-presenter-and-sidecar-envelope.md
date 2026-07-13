# ADR 0007 — Shared presenter; sidecar emits `{ snapshot, view }`

- Status: Accepted
- Date: 2026-07-10
- Updates: ADR 0004 (sidecar output), ADR 0005 (core API boundary)

## Context

The unified design (drain-everywhere; mana orbs in the indicator and per provider;
the orb tracks a user-selected window — `session` by default, switchable to
`weekly` — and takes both its fill and color from that same window) means every
platform derives the same presentation values from a `UsageSnapshot`: remaining
(`100 − usedPct`), severity tier, the tracked window's status, which items to show,
the window label, the collapsed summary. If each native UI (GJS, C#/WPF,
Swift/SwiftUI) computed these,
the logic would be written three times and drift.

The core stays a pure domain engine (it produces `UsageSnapshot`); it does not know
about display.

## Decision

Introduce a **shared presenter** and make it the single home of display logic.

- A **presenter** package (TypeScript, depends only on the core's contract types)
  maps `(UsageSnapshot, uiConfig) → ViewModel`. The **`ViewModel` is display-ready
  DATA, not UI** — semantic severity tiers (`green`/`orange`/`red`), fill percents
  (remaining), readouts, which items, window labels, the provider summary — **plus
  raw timestamps** (`resetsAt`, `fetchedAt`) so each UI can format live countdowns
  itself. No widgets, no pixels, no markup.
- **GNOME** imports the presenter directly (GJS) and renders the `ViewModel`.
- The **sidecar** (Windows/macOS) runs the presenter and emits an envelope on
  stdout: **`{ version, locale, snapshot, view }`** — the raw `UsageSnapshot`
  (`snapshot`), the resolved `ViewModel` (`view`), and the `locale` that `view`
  was rendered in. Native UIs consume `view`; `snapshot` is included for
  completeness / future needs.
- **Native UIs only render.** They never recompute display values. Live,
  time-relative strings ("Resets in 2h 27m", "upd. 4m ago") are formatted in the
  UI from the timestamps, because the non-resident sidecar cannot keep them current.
- **Locale is selectable end-to-end** (added by #48). The sidecar accepts
  `--locale <bcp47>` / `MANABARS_LOCALE` and threads it into the presenter, then
  echoes the resolved value (English by default) as the envelope's `locale` so a
  client re-derives its live-tick strings in the same language — baked and live
  text never disagree. GNOME reads the same value from its own `locale` setting.

## Consequences

- Display logic is written **once** and tested once (the presenter, via Vitest with
  `UsageSnapshot` fixtures → asserted `ViewModel`). Windows/macOS add almost no new
  automated test surface — only their native rendering, verified visually against
  the mockups and by running.
- **Supersedes ADR 0004's** "stdout = a single `UsageSnapshot` JSON": stdout is now
  the `{ version, locale, snapshot, view }` envelope. stderr/exit-code contract unchanged.
- The presenter that the GNOME tickets planned to build inside the GNOME package
  moves to the shared package; GNOME and the sidecar both depend on it.
- `CONTEXT.md` gains the presenter/`ViewModel`/envelope vocabulary.

## Alternatives rejected

- **Sidecar emits raw `UsageSnapshot` only; each native UI presents.** Reimplements
  the same display arithmetic in GJS, C#, and Swift — the duplication the whole
  architecture exists to avoid.
- **Sidecar emits only the `ViewModel`** (no raw snapshot). Rejected in favor of
  shipping both: the data is already in hand, and keeping `snapshot` avoids a
  contract change if a UI later needs a raw field the `ViewModel` didn't surface.
