# @manabars/presenter

The pure, platform-agnostic **presenter**: it maps a core
[`UsageSnapshot`](../core) + a `UiConfig` to a fully-resolved `WidgetView` that a
platform UI paints verbatim. **All UI logic lives here** (severity→color, the
"remaining" idiom for orb + bars + summary, the orb's tracked window,
reset/window formatting, freshness, panel modes) so it is testable without any
running UI. This is the single automated test seam (Vitest).

It depends only on `@manabars/core`'s contract types. Every platform stands on
it: the GNOME extension imports it directly; the sidecar bundles it so Windows
and macOS render the same `WidgetView`. See ADR 0007 (shared presenter +
envelope) and ADR 0005 (core API).

## Public API

```ts
import { presentWidget } from "@manabars/presenter";
import type { WidgetView, UiConfig /* … */ } from "@manabars/presenter";

const view: WidgetView = presentWidget(snapshot, uiConfig);
```

`WidgetView` is plain display data (severity tiers, remaining fill %, readouts,
which items, labels) plus raw timestamps — the consumer only paints and formats
live countdowns.

## Test & typecheck

```bash
pnpm --filter @manabars/presenter test
pnpm --filter @manabars/presenter typecheck
```
