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
  snapshot: UsageSnapshot;
  view: WidgetView;
}
