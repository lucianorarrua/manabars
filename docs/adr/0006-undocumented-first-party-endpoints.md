# ADR 0006 — Accepted risk: dependency on undocumented first-party endpoints

- Status: Accepted (risk acknowledged)
- Date: 2026-07-09

## Context

ManaBars reads plan usage from endpoints that are **private, undocumented, and
first-party** to the official CLIs:

- Claude: `GET https://api.anthropic.com/api/oauth/usage`, requiring the
  `anthropic-beta: oauth-2025-04-20` header and a token from the Claude CLI's
  OAuth client (`client_id 9d1c250a-…`, `User-Agent: claude-cli/1.0`).
- OpenAI/Codex: `GET https://chatgpt.com/backend-api/wham/usage`, with
  `User-Agent: codex-cli` and the Codex CLI's OAuth client.

There is no public, documented, third-party API for "my plan usage." To read
these endpoints we effectively reuse the official CLIs' OAuth client identity and
beta headers.

## Decision

**Accept the risk.** For a personal tool that mirrors `ai-usagebar`'s proven
approach, the value (seeing usage without opening a browser) outweighs the
fragility. We do not attempt to build on a "supported" API because none exists.

## Risks accepted

- **Endpoints/response shapes can change without notice** — a provider update can
  break parsing or the whole fetch. Parsers must fail soft (per-provider
  `status: "error"`, never crash the widget) and be quick to patch.
- **Beta headers / client IDs can be revoked or rotated** by the provider.
- **Terms of service:** reusing first-party OAuth clients for a third-party tool
  may sit outside intended use. This is a personal, non-distributed tool with no
  telemetry; revisit before any public distribution.

## Mitigations

- Isolate all provider-specific request/response knowledge in the per-provider
  adapters/parsers, so a breakage is localized and cheap to fix.
- Fail soft: a broken provider degrades to `status: "error"` + last cached data
  (stale), never a crash (ADR 0003).
- Track `ai-usagebar` upstream as the canary — if their calls change, ours must
  follow.
