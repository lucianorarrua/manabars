#!/usr/bin/env bun
/**
 * Sidecar entrypoint — the composition root compiled to a single executable
 * (`bun build --compile`). It only wires the real runtime ports and delegates to
 * `main`; all logic lives in `main`/`config`/`ports` so it stays testable.
 */

import { homedir } from "node:os";
import { parseConfig } from "./config.js";
import { main } from "./main.js";
import { createRuntimePorts } from "./ports.js";

const argv = process.argv.slice(2);
const env = process.env;

const config = parseConfig(argv, env, { platform: process.platform, home: homedir() });
const ports = createRuntimePorts({ cacheDir: config.cacheDir });

// Set exitCode (don't `process.exit`) so the single stdout write flushes fully
// on a pipe before the process ends.
process.exitCode = await main(argv, env, ports, (chunk) => process.stdout.write(chunk));
