/**
 * The sidecar's stdout contract. The non-JS UIs (Windows/macOS) spawn the
 * sidecar, read exactly one of these JSON objects on stdout, and render `view`
 * verbatim. `snapshot` is shipped alongside for completeness / future needs.
 * See ADR 0004 and ADR 0007.
 */

import type { UsageSnapshot } from "@manabars/core";
import type { WidgetView } from "@manabars/presenter";

export interface SidecarEnvelope {
  /**
   * Envelope schema version — guards the sidecar boundary against contract
   * drift. Bumped in lock-step with the core `CONTRACT_VERSION`, so a native
   * client can reject an envelope it was not built to parse.
   */
  version: number;
  /**
   * The BCP-47 locale the `view` strings were rendered in (the resolved
   * `--locale`, English by default). Native clients re-derive their live-tick
   * strings in this same locale so the baked and live text always agree
   * (spec #48). The producer always emits it; it was added without a version
   * bump, so a client parsing an older envelope simply finds it absent and
   * falls back to English (the C# side types it as nullable).
   */
  locale: string;
  snapshot: UsageSnapshot;
  view: WidgetView;
}
