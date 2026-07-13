/**
 * The sidecar's testable heart: `main(argv, env, ports, stdout)`.
 *
 * Ports and the stdout sink are injected, so the whole run can be exercised with
 * mocked ports and no real process/filesystem/network (AC: envelope well-formed,
 * `view` matches the presenter, exit codes correct). The thin `index.ts` wires
 * the real runtime ports and calls this.
 *
 * Contract (ADR 0004 / 0007):
 *  - exactly one `{ version, snapshot, view }` JSON on `stdout`;
 *  - logs on stderr (via the logger port);
 *  - exit `0` when an envelope was produced — even if a provider is in `error`;
 *  - non-zero only on catastrophic failure (no envelope at all).
 */

import { CONTRACT_VERSION, createManabars, type Ports } from "@manabars/core";
import { DEFAULT_LOCALE, presentWidget } from "@manabars/presenter";
import { parseConfig } from "./config.js";
import type { SidecarEnvelope } from "./envelope.js";

/** Where the single envelope is written. `index.ts` passes `process.stdout.write`. */
export type StdoutSink = (chunk: string) => void;

export async function main(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  ports: Ports,
  stdout: StdoutSink,
): Promise<number> {
  try {
    // Deterministic: derived from argv/env only. The injected ports own their
    // storage, so `main` never touches `process`/fs to build config.
    const config = parseConfig(argv, env);

    const core = createManabars({ ports, config: config.core });
    const snapshot = await core.getSnapshot({ refresh: config.refresh });

    // Present against the snapshot's own instant so `view` and `snapshot` never
    // disagree, even if the clock advanced between the fetch and now.
    const now = new Date(snapshot.generatedAt);
    const view = presentWidget(snapshot, { ...config.ui, now });

    // Echo the resolved locale (the presenter's own English default when unset) so
    // native clients re-derive their live-tick strings in the same language (#48).
    const locale = config.ui.locale ?? DEFAULT_LOCALE;
    const envelope: SidecarEnvelope = { version: CONTRACT_VERSION, locale, snapshot, view };
    stdout(`${JSON.stringify(envelope)}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ports.logger.error(`sidecar: fatal — could not produce an envelope: ${message}`);
    return 1;
  }
}
