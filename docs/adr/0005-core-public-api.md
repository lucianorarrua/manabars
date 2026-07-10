# ADR 0005 — Core public API surface

- Status: Accepted
- Date: 2026-07-09

## Context

The data the core exposes (`UsageSnapshot`) was defined in ADR 0001, but not the
entry point platforms call. The core is a deep module: it should hide auth,
refresh, fetch, parsing, caching, staleness, and pace behind a minimal surface.

## Decision

Two calls:

```ts
const manabars = createManabars({
  ports: { fs, http, clock, cache, settings, logger },
  config: {
    providers: ["anthropic", "openai"],
    credentialPaths?: { anthropic?: string; openai?: string },
    minIntervalSec: 300,
    thresholds?: {
      warnPct?: number;        // default 80
      exhaustedPct?: number;   // default 100
      paceTolerancePct?: number; // default 5
    },
  },
});

const snapshot: UsageSnapshot = await manabars.getSnapshot({
  refresh?: string[]  // providers to force-fresh; omitted → honor cache + interval
});
```

- **All ports are injected** through `createManabars`; the core never constructs
  them. This is what makes it testable with mocks and portable to GJS and the
  sidecar runtime.
- **Static config** (providers, credential paths, min interval, thresholds) goes
  in `createManabars`; **per-poll options** (which providers to force-refresh) go
  in `getSnapshot`.
- **Status and pace thresholds are configurable with sensible defaults** (`warn`
  at 80%, `exhausted` at 100%, pace tolerance ±5%), so a UI can tune them without
  recompiling the core.

## Consequences

- Surface to learn is two functions; everything else is internal.
- `getSnapshot` is the single one-shot operation the platform heartbeat calls
  (ADR 0003) and the single thing the sidecar runs per invocation (ADR 0004).
