# @manabars/core

Reusable core of the widget. **Contains no UI and no dependencies on any desktop.**
It must be importable both from GJS (GNOME) and from Node/Electron/Tauri (Windows/macOS).

## Responsibilities

- `oauth/` — read local credentials and refresh expired tokens.
  - `anthropic` → `~/.claude/.credentials.json`
  - `openai` → `~/.codex/auth.json` (+ optional `OPENAI_ADMIN_KEY`)
  - `jwt` — decoding/expiry helpers.
- `vendors/` — per provider: `adapter` (common interface), fetch to the usage API, and a `parser`
  that normalizes the response into a common usage model.

## Design principle

The core exposes **normalized**, platform-agnostic usage data. Anything that depends on how it
is drawn (panels, icons, theme colors) lives in `packages/platforms/*`, not here.
