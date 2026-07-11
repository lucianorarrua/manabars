/**
 * Ports — everything the core touches the outside world with. Each platform
 * implements them with its native technology (Gio/libsoup/GLib on GNOME; the
 * runtime's fs/fetch/timers in the sidecar). The core never constructs them;
 * they are injected via `createManabars`. See proposal §4.3 and ADR 0003.
 */

/** Read and (atomically) rewrite credential files. */
export interface FileSystem {
  readFile(path: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  /** Rename/replace a path — the atomic step of a temp-file write-back. */
  rename(from: string, to: string): Promise<void>;
}

export interface HttpRequest {
  url: string;
  headers?: Record<string, string>;
}

export interface HttpPostRequest extends HttpRequest {
  /** Raw request body (e.g. a JSON string). */
  body?: string;
}

export interface HttpResponse {
  status: number;
  /** Raw response body; adapters parse it (JSON) themselves. */
  body: string;
}

/** GET usage endpoints with a Bearer token; POST token refreshes. */
export interface HttpClient {
  get(request: HttpRequest): Promise<HttpResponse>;
  post(request: HttpPostRequest): Promise<HttpResponse>;
}

/** Current time — injected so tests are deterministic and token expiry is testable. */
export interface Clock {
  now(): Date;
}

/** Last-good snapshot per provider, disk-backed, surviving between sidecar runs. */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Platform-native config storage (GSettings, native file/registry). */
export interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Logs must never leak tokens. */
export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/** Read a named cookie for a domain from the host's browser cookie store. Optional. */
export interface CookieJar {
  /** The cookie value, or null when absent/undecryptable. Never throws for a normal miss. */
  getCookie(domain: string, name: string): Promise<string | null>;
}

/**
 * The six ports the core requires, plus optional extras a platform may provide.
 * `cookies` is optional: platforms that cannot read the browser cookie store may
 * omit it, and cookie-based providers (e.g. Cursor) then degrade to a per-provider
 * `error` rather than crashing the snapshot.
 */
export interface Ports {
  fs: FileSystem;
  http: HttpClient;
  clock: Clock;
  cache: CacheStore;
  settings: SettingsStore;
  logger: Logger;
  /** Browser cookie source; absent on platforms that can't read one. */
  cookies?: CookieJar;
}
