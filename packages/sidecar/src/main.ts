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

import { homedir } from "node:os";
import { CONTRACT_VERSION, createManabars, type Ports } from "@manabars/core";
import { presentWidget } from "@manabars/presenter";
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
    // Platform/home only steer the (here-unused) default cache dir; the injected
    // ports already own their storage. Keeping the call here means one config
    // parser feeds both the composition root and `main`.
    const config = parseConfig(argv, env, { platform: process.platform, home: homedir() });

    const core = createManabars({ ports, config: config.core });
    const snapshot = await core.getSnapshot({ refresh: config.refresh });

    // Present against the snapshot's own instant so `view` and `snapshot` never
    // disagree, even if the clock advanced between the fetch and now.
    const now = new Date(snapshot.generatedAt);
    const view = presentWidget(snapshot, { ...config.ui, now });

    const envelope: SidecarEnvelope = { version: CONTRACT_VERSION, snapshot, view };
    stdout(`${JSON.stringify(envelope)}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ports.logger.error(`sidecar: fatal — could not produce an envelope: ${message}`);
    return 1;
  }
}
