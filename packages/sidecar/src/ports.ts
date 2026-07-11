/**
 * The sidecar's implementation of the core's `Ports` (ADR 0003, ADR 0004). Where
 * GNOME binds the ports to Gio/libsoup/GLib, the sidecar binds them to its own
 * runtime: Node-compatible `fs`, the global `fetch`, timers, and a disk cache
 * directory. Written against the `node:*` + WHATWG-`fetch` surface so the exact
 * same code runs under Node (Vitest) and the Bun-compiled binary.
 *
 * The optional `cookies` port is intentionally omitted: the sidecar has no
 * portable browser-cookie reader, so cookie-based providers (e.g. Cursor)
 * degrade to a per-provider `error` — the contract's designed soft failure.
 *
 * Logs go to **stderr only** so stdout stays a clean single-envelope stream.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { CacheStore, Logger, Ports, SettingsStore } from "@manabars/core";

/** Expand a leading `~` to the user's home directory (default cred paths use it). */
function expandHome(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(homedir(), p.slice(2));
  return p;
}

function makeFs() {
  return {
    readFile: (p: string) => readFile(expandHome(p), "utf8"),
    writeFile: (p: string, data: string) => writeFile(expandHome(p), data, "utf8"),
    rename: (from: string, to: string) => rename(expandHome(from), expandHome(to)),
  };
}

const DEFAULT_HTTP_TIMEOUT_MS = 30_000;

/** `fetch`-backed HTTP with a hard per-request timeout, so a hung endpoint can't
 * wedge the (non-resident) sidecar forever. */
function makeHttp(timeoutMs = DEFAULT_HTTP_TIMEOUT_MS) {
  async function send(
    method: "GET" | "POST",
    req: { url: string; headers?: Record<string, string>; body?: string },
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(req.url, {
        method,
        headers: req.headers,
        body: method === "POST" ? req.body : undefined,
        signal: controller.signal,
      });
      const body = await response.text();
      return { status: response.status, body };
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    get: (req: { url: string; headers?: Record<string, string> }) => send("GET", req),
    post: (req: { url: string; headers?: Record<string, string>; body?: string }) =>
      send("POST", req),
  };
}

/** Sanitize a cache/settings key into a safe single-path-segment filename. */
function safeFileName(key: string): string {
  return key.replace(/[^a-z0-9_-]/gi, "_");
}

/**
 * Disk-backed last-good snapshot per provider, under `cacheDir`. Surviving
 * between sidecar runs is the whole point — the core serves cached data within
 * the poll interval and falls back to it when a fetch fails (ADR 0003).
 */
function makeCache(cacheDir: string): CacheStore {
  const pathFor = (key: string) => path.join(cacheDir, `${safeFileName(key)}.json`);
  let ensured = false;
  const ensureDir = async () => {
    if (ensured) return;
    await mkdir(cacheDir, { recursive: true });
    ensured = true;
  };

  return {
    async get(key: string): Promise<string | null> {
      try {
        return await readFile(pathFor(key), "utf8");
      } catch {
        return null; // absent cache is a miss, not an error
      }
    },
    async set(key: string, value: string): Promise<void> {
      await ensureDir();
      await writeFile(pathFor(key), value, "utf8");
    },
  };
}

/**
 * Generic key/value store for the core's `SettingsStore` port, backed by one
 * JSON file in `cacheDir`. The current core does not use it, but the port is
 * part of the contract, so it is real (durable) rather than a stub.
 */
function makeSettingsStore(cacheDir: string): SettingsStore {
  const file = path.join(cacheDir, "settings.json");
  const read = async (): Promise<Record<string, string>> => {
    try {
      const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
      return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  };

  return {
    async get(key: string): Promise<string | null> {
      const value = (await read())[key];
      return typeof value === "string" ? value : null;
    },
    async set(key: string, value: string): Promise<void> {
      await mkdir(cacheDir, { recursive: true });
      const store = await read();
      store[key] = value;
      await writeFile(file, JSON.stringify(store), "utf8");
    },
  };
}

/** stderr logger. Never touches stdout; forwards only what the core hands it
 * (the core is written to keep secrets out of its messages). */
function makeLogger(): Logger {
  const emit = (level: string, message: string, args: unknown[]) => {
    const line = args.length > 0 ? `manabars [${level}] ${message} ${args.map(String).join(" ")}` : `manabars [${level}] ${message}`;
    process.stderr.write(`${line}\n`);
  };
  return {
    debug: (message, ...args) => emit("debug", message, args),
    info: (message, ...args) => emit("info", message, args),
    warn: (message, ...args) => emit("warn", message, args),
    error: (message, ...args) => emit("error", message, args),
  };
}

export interface RuntimePortOptions {
  cacheDir: string;
  /** Per-request HTTP timeout; defaults to 30s. */
  httpTimeoutMs?: number;
}

/** Assemble the six ports the core requires from the sidecar runtime. */
export function createRuntimePorts(options: RuntimePortOptions): Ports {
  return {
    fs: makeFs(),
    http: makeHttp(options.httpTimeoutMs),
    clock: { now: () => new Date() },
    cache: makeCache(options.cacheDir),
    settings: makeSettingsStore(options.cacheDir),
    logger: makeLogger(),
  };
}
