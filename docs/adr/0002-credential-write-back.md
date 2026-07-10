# ADR 0002 — Reuse CLI credentials, refresh with write-back

- Status: Accepted
- Date: 2026-07-09

## Context

The usage endpoints are **private, first-party endpoints gated to the official
CLIs' OAuth clients**:

- Claude: `GET /api/oauth/usage` requires a Bearer token **plus** the
  `anthropic-beta: oauth-2025-04-20` header; refresh uses the Claude CLI's
  `client_id` (`9d1c250a-…`) and `User-Agent: claude-cli/1.0`.
- OpenAI/Codex: `chatgpt.com/backend-api/wham/usage` with `User-Agent: codex-cli`
  and the Codex CLI's `client_id` (`app_EMoam…`).

There is no third-party OAuth app registration that grants access to a user's
plan usage. Credentials already exist on disk (`~/.claude/.credentials.json`,
`~/.codex/auth.json`), written by the official CLIs, which also refresh and
rewrite them. An OAuth refresh may rotate the `refresh_token`.

## Decision

**Reuse the CLI credentials on disk; do not implement our own login.** When the
access token is expired, refresh proactively and **write the refreshed tokens
back to the same file atomically** (write to a temp file + rename; re-read and
merge the existing document just before writing). The CLI's credentials file
stays the **single source of truth**, so persisting a rotated refresh token there
keeps the official CLI working.

This is "Option A plain": always write back to the shared file.

## Alternatives rejected

- **ManaBars runs its own OAuth login and owns its own credential files.**
  Technically infeasible: the usage endpoints only accept the official CLIs'
  OAuth clients + beta headers, so we would have to impersonate the CLI's
  `client_id`, run a browser + localhost-callback flow on all three platforms
  (awkward from a GNOME Shell panel), and still share the same OAuth identity as
  the CLI — so the rotation/race problem is not solved, only relocated. Also
  contradicts the explicit non-goal "no own login."
- **Read-only, never refresh.** Safest for the CLI login, but the widget shows
  stale/expired data whenever the user hasn't recently run the CLI — it degrades
  the core value (always-on monitoring).
- **In-memory refresh, no write-back.** If the provider rotates the refresh
  token, we burn it without persisting it, breaking the CLI's stored token.
- **A′ — minimal write-back** (own cache for access-token refreshes; write the
  CLI file only on rotation). Defensible and reduces the race window, but adds a
  second token store and refresh-vs-rotation branching. Deferred; revisit if the
  race proves real in practice.

## Consequences

- Residual risk: a simultaneous-refresh race with the official CLI. Low
  probability on a single-user desktop; atomic writes prevent file corruption.
- Credentials never leave the machine except to the provider's own refresh and
  usage endpoints (HTTPS). No telemetry.
- Applies to both delivery modes: GNOME refreshes in-process; the sidecar
  refreshes on each poll before exiting. Credential paths are configurable.
