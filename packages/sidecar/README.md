# @manabars/sidecar

The core + presenter compiled to a **single self-contained executable** that the
non-JS UIs (Windows/macOS) run on each poll. It reads config, resolves one
`UsageSnapshot`, presents it, prints a `{ version, snapshot, view }` envelope on
stdout, and exits. It is **not resident** — the native app owns the heartbeat and
respawns it. Built for spec [#15](https://github.com/lucianorarrua/manabars/issues/15)
/ ticket #26. See [ADR 0004](../../docs/adr/0004-platform-delivery.md) and
[ADR 0007](../../docs/adr/0007-shared-presenter-and-sidecar-envelope.md).

## Shape

- **`src/config.ts`** — pure parsers. `parseConfig(argv, env)` → the core's
  `ManabarsConfig` + the presenter UI config + refresh list (all `main` needs,
  fully deterministic). `resolveCacheDir(argv, env, ctx)` resolves the disk dir
  separately — it's the one setting needing platform/home, used only by the
  composition root. CLI flags win over environment.
- **`src/ports.ts`** — the six core ports (`fs`/`http`/`clock`/`cache`/`settings`/
  `logger`) on the Node-compatible runtime (`node:fs`, global `fetch`, disk cache).
  Written to the `node:*`/`fetch` surface so the identical code runs under Node
  (Vitest) and the Bun-compiled binary. The optional `cookies` port is omitted, so
  cookie-based providers (Cursor) degrade to a per-provider `error`.
- **`src/main.ts`** — `main(argv, env, ports, stdout)`: the testable heart, with
  ports and the stdout sink injected.
- **`src/index.ts`** — the entrypoint compiled to the executable; wires the real
  runtime ports and calls `main`.
- **`src/envelope.ts`** — the `SidecarEnvelope` (`{ version, snapshot, view }`) type.

## Invocation contract

- **Input:** CLI flags (and matching env vars) — providers, credential paths,
  force-refresh list, principal provider, orb window, panel mode, thresholds,
  cache dir. See `parseConfig` for the full flag/env table.
- **stdout:** exactly one `{ version, snapshot, view }` JSON object, newline-
  terminated. Nothing else.
- **stderr:** logs only, so stdout always parses cleanly.
- **Exit code:** `0` when an envelope was produced — even if a provider inside is
  `status: "error"`; non-zero only on catastrophic failure (no envelope at all).

### Flags / env (flags override env)

| Flag | Env | Meaning |
| --- | --- | --- |
| `--providers a,b` | `MANABARS_PROVIDERS` | Providers to poll |
| `--refresh a,b` | `MANABARS_REFRESH` | Force-fresh this run (bypass cache interval) |
| `--principal-provider p` | `MANABARS_PRINCIPAL_PROVIDER` | Provider shown in the orb |
| `--orb-window session\|weekly` | `MANABARS_ORB_WINDOW` | Window the orb tracks |
| `--panel-mode …` | `MANABARS_PANEL_MODE` | `icon-percent` / `icon-only` / `compact` |
| `--min-interval-sec N` | `MANABARS_MIN_INTERVAL_SEC` | Cache reuse interval (default 300) |
| `--warn-pct N` / `--exhausted-pct N` / `--pace-tolerance-pct N` | `MANABARS_WARN_PCT` / … | Thresholds |
| `--credential-path p=/path` (repeatable) | `MANABARS_CREDENTIAL_PATH_<PROVIDER>` | Credential file overrides |
| `--cache-dir /path` | `MANABARS_CACHE_DIR` | Disk cache directory |
| `--time-zone Z` / `--locale L` | `MANABARS_TIME_ZONE` / `MANABARS_LOCALE` | Absolute-reset formatting |
| _(env only)_ | `MANABARS_API_KEY_<PROVIDER>` | API keys for key-based providers (kept off the process table) |

## Build

```bash
pnpm --filter @manabars/core build   # the sidecar bundles the core's dist
pnpm --filter @manabars/sidecar build # → dist/manabars-sidecar (bun --compile)
```

The Windows/macOS installers bundle the produced executable. The 100 MB binary is
git-ignored (`dist/`); it is a build artifact.

## Test

```bash
pnpm --filter @manabars/sidecar test
```

Vitest exercises `main` with mocked ports (canned cached providers → no real
network) and the pure `parseConfig`. The presenter's own display logic is tested
in `@manabars/presenter`; here we assert the envelope is well-formed, `view`
equals what the presenter produces, and the exit codes are correct.
