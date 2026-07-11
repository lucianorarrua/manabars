/**
 * GJS implementations of the six core ports (hexagonal architecture — ADR 0003).
 * The core stays platform-agnostic; here we bind it to Gio, libsoup and GLib.
 * Everything returns a Promise so the core's async flow works unchanged.
 *
 * No token ever reaches a log line: the logger only forwards what the core hands
 * it, and the core is written to keep secrets out of messages.
 */

import GLib from "gi://GLib";
import Gio from "gi://Gio";
import Soup from "gi://Soup";

const decoder = new TextDecoder("utf-8");
const encoder = new TextEncoder();

/** Expand a leading "~" to the user's home dir (default credential paths use it). */
function expandHome(path) {
  if (path === "~") return GLib.get_home_dir();
  if (path.startsWith("~/")) return GLib.build_filenamev([GLib.get_home_dir(), path.slice(2)]);
  return path;
}

function makeFs() {
  return {
    readFile(path) {
      const file = Gio.File.new_for_path(expandHome(path));
      return new Promise((resolve, reject) => {
        file.load_contents_async(null, (obj, res) => {
          try {
            const [ok, contents] = obj.load_contents_finish(res);
            if (!ok) throw new Error(`could not read ${path}`);
            resolve(decoder.decode(contents));
          } catch (e) {
            reject(e);
          }
        });
      });
    },

    writeFile(path, data) {
      const file = Gio.File.new_for_path(expandHome(path));
      const bytes = new GLib.Bytes(encoder.encode(data));
      return new Promise((resolve, reject) => {
        file.replace_contents_bytes_async(
          bytes,
          null,
          false,
          Gio.FileCreateFlags.REPLACE_DESTINATION,
          null,
          (obj, res) => {
            try {
              obj.replace_contents_finish(res);
              resolve();
            } catch (e) {
              reject(e);
            }
          },
        );
      });
    },

    /** The atomic step of the credential write-back: replace `to` with `from`. */
    rename(from, to) {
      const src = Gio.File.new_for_path(expandHome(from));
      const dst = Gio.File.new_for_path(expandHome(to));
      return new Promise((resolve, reject) => {
        src.move_async(
          dst,
          Gio.FileCopyFlags.OVERWRITE,
          GLib.PRIORITY_DEFAULT,
          null,
          null,
          (obj, res) => {
            try {
              obj.move_finish(res);
              resolve();
            } catch (e) {
              reject(e);
            }
          },
        );
      });
    },
  };
}

function makeHttp() {
  const session = new Soup.Session();
  session.timeout = 30;

  function send(method, { url, headers, body }) {
    const message = Soup.Message.new(method, url);
    if (!message) return Promise.reject(new Error(`invalid request URL: ${url}`));

    const requestHeaders = message.get_request_headers();
    for (const [name, value] of Object.entries(headers ?? {})) {
      // Content-Type belongs on the body, not the header list, in Soup 3.
      if (name.toLowerCase() === "content-type") continue;
      requestHeaders.append(name, value);
    }
    if (body != null) {
      const contentType = headers?.["Content-Type"] ?? "application/json";
      message.set_request_body_from_bytes(contentType, new GLib.Bytes(encoder.encode(body)));
    }

    return new Promise((resolve, reject) => {
      session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (obj, res) => {
        try {
          const bytes = obj.send_and_read_finish(res);
          const data = bytes ? bytes.get_data() : null;
          resolve({
            status: message.get_status(),
            body: data ? decoder.decode(data) : "",
          });
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  return {
    get: (request) => send("GET", request),
    post: (request) => send("POST", request),
  };
}

/** Disk-backed last-good snapshot per provider, under the user cache dir. */
function makeCache() {
  const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), "manabars"]);
  GLib.mkdir_with_parents(dir, 0o700);
  const fs = makeFs();
  const pathFor = (key) => GLib.build_filenamev([dir, `${key.replace(/[^a-z0-9_-]/gi, "_")}.json`]);

  return {
    async get(key) {
      try {
        return await fs.readFile(pathFor(key));
      } catch {
        return null; // absent cache is a miss, not an error
      }
    },
    set(key, value) {
      return fs.writeFile(pathFor(key), value);
    },
  };
}

/**
 * Generic key/value store for the core's SettingsStore port, backed by a single
 * GSettings string key holding a JSON object (GSettings needs a fixed schema, so
 * arbitrary core keys live inside one blob).
 */
function makeSettingsStore(gsettings) {
  const read = () => {
    try {
      return JSON.parse(gsettings.get_string("port-store")) ?? {};
    } catch {
      return {};
    }
  };
  return {
    async get(key) {
      const value = read()[key];
      return typeof value === "string" ? value : null;
    },
    async set(key, value) {
      const store = read();
      store[key] = value;
      gsettings.set_string("port-store", JSON.stringify(store));
    },
  };
}

function makeLogger() {
  const tag = "ManaBars:";
  return {
    debug: (message, ...args) => console.debug(tag, message, ...args),
    info: (message, ...args) => console.info(tag, message, ...args),
    warn: (message, ...args) => console.warn(tag, message, ...args),
    error: (message, ...args) => console.error(tag, message, ...args),
  };
}

/*
 * ── Cookie port ─────────────────────────────────────────────────────────────
 * Read a named cookie for a domain from the local browser profiles, so
 * cookie-based providers (Cursor) can reuse the browser's cursor.com session.
 *
 * Chromium-family cookies live in an SQLite `Cookies` DB with the value
 * encrypted (Linux "Login Data" scheme):
 *   - prefix "v10": AES-128-CBC, key = PBKDF2-HMAC-SHA1("peanuts","saltysalt",
 *     iters=1, 16 bytes) — a well-known constant on Linux; IV = 16×0x20.
 *   - prefix "v11": same cipher but the password is the "Chrome Safe Storage"
 *     secret from the OS keyring (secret-tool). Skipped when the keyring is
 *     unavailable.
 *   Chromium ≥ 10.12 prepends a 32-byte SHA256 domain hash to the plaintext,
 *   which we strip when the leading block is non-printable.
 * Firefox stores cookies in `cookies.sqlite` (`moz_cookies`) in plaintext.
 *
 * Crypto is done through system tools (GJS has no built-in crypto): `sqlite3`
 * for the DBs, `openssl` for AES, `python3` for the v11 key derivation, and
 * `secret-tool` for the keyring. Any missing tool or failed step degrades to
 * null — this port never throws and NEVER logs a cookie value.
 */

/** The well-known Linux Chromium v10 AES key (PBKDF2 of "peanuts"/"saltysalt"/1). */
const CHROMIUM_V10_KEY_HEX = "fd621fe5a2b402539dfa147ca9272778";
/** The v10/v11 IV: 16 space bytes (0x20). */
const CHROMIUM_IV_HEX = "20".repeat(16);

/** Chromium-family config roots and the profile subdirs to scan within each. */
const CHROMIUM_ROOTS = [
  "google-chrome",
  "chromium",
  "BraveSoftware/Brave-Browser",
  "microsoft-edge",
  "vivaldi",
];
const CHROMIUM_PROFILES = ["Default", "Profile 1", "Profile 2", "Profile 3"];
/** Keyring application names to try for the "Safe Storage" secret (v11). */
const CHROMIUM_KEYRING_APPS = ["chrome", "chromium", "brave", "microsoft-edge", "vivaldi"];

/** Run a subprocess and resolve with { status, stdout: GLib.Bytes|null }. Never rejects. */
function runProcess(argv, stdinBytes) {
  return new Promise((resolve) => {
    try {
      let flags = Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE;
      if (stdinBytes) flags |= Gio.SubprocessFlags.STDIN_PIPE;
      const proc = Gio.Subprocess.new(argv, flags);
      proc.communicate_async(stdinBytes ?? null, null, (obj, res) => {
        try {
          const [, stdout] = obj.communicate_finish(res);
          resolve({ status: obj.get_exit_status(), stdout });
        } catch {
          resolve({ status: -1, stdout: null });
        }
      });
    } catch {
      resolve({ status: -1, stdout: null });
    }
  });
}

/** Copy a (possibly locked) DB to a fresh temp file; returns the temp path or null. */
async function copyDbToTemp(dbPath) {
  const src = Gio.File.new_for_path(dbPath);
  if (!src.query_exists(null)) return null;
  // g_file_open_tmp returns [fd, path]; close the fd (we only want the path) and
  // guard the call so this helper honors the port's "never throws" contract.
  let tmpPath;
  try {
    const [fd, name] = GLib.file_open_tmp("manabars-cookies-XXXXXX.sqlite");
    GLib.close(fd);
    tmpPath = name;
  } catch {
    return null;
  }
  const dst = Gio.File.new_for_path(tmpPath);
  return new Promise((resolve) => {
    src.copy_async(
      dst,
      Gio.FileCopyFlags.OVERWRITE,
      GLib.PRIORITY_DEFAULT,
      null,
      null,
      (obj, res) => {
        try {
          obj.copy_finish(res);
          resolve(tmpPath);
        } catch {
          GLib.unlink(tmpPath);
          resolve(null);
        }
      },
    );
  });
}

function removeFile(path) {
  if (path) GLib.unlink(path);
}

/** Escape a value for a single-quoted SQL string literal. */
function sqlQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** Run one SELECT against a temp copy of `dbPath`; returns the first row string or null. */
async function querySqlite(dbPath, sql) {
  const tmp = await copyDbToTemp(dbPath);
  if (!tmp) return null;
  try {
    const { status, stdout } = await runProcess(["sqlite3", "-noheader", tmp, sql]);
    if (status !== 0 || !stdout) return null;
    const text = decoder.decode(stdout.get_data() ?? new Uint8Array()).trim();
    return text.length > 0 ? text.split("\n")[0].trim() : null;
  } finally {
    removeFile(tmp);
  }
}

/** Convert a hex string to a Uint8Array (returns null on malformed input). */
function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.substr(i * 2, 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

/** Fetch the "Chrome Safe Storage" keyring secret for v11, or null when unavailable. */
async function chromiumSafeStorageKey() {
  for (const app of CHROMIUM_KEYRING_APPS) {
    const { status, stdout } = await runProcess([
      "secret-tool",
      "lookup",
      "application",
      app,
    ]);
    if (status === 0 && stdout) {
      const secret = decoder.decode(stdout.get_data() ?? new Uint8Array());
      if (secret.length > 0) return secret;
    }
  }
  return null;
}

/** Derive a v11 AES key (PBKDF2-HMAC-SHA1, salt "saltysalt", 1 iter, 16 bytes) via python3. */
async function deriveV11KeyHex(secret) {
  const script =
    "import sys,hashlib,binascii;" +
    "s=sys.stdin.buffer.read();" +
    "print(binascii.hexlify(hashlib.pbkdf2_hmac('sha1',s,b'saltysalt',1,16)).decode())";
  const { status, stdout } = await runProcess(
    ["python3", "-c", script],
    new GLib.Bytes(encoder.encode(secret)),
  );
  if (status !== 0 || !stdout) return null;
  const hex = decoder.decode(stdout.get_data() ?? new Uint8Array()).trim();
  return /^[0-9a-f]{32}$/.test(hex) ? hex : null;
}

/** AES-128-CBC decrypt `cipherBytes` with a hex key, no padding; returns bytes or null. */
async function aesDecrypt(cipherBytes, keyHex) {
  const { status, stdout } = await runProcess(
    ["openssl", "enc", "-aes-128-cbc", "-d", "-nopad", "-K", keyHex, "-iv", CHROMIUM_IV_HEX],
    new GLib.Bytes(cipherBytes),
  );
  if (status !== 0 || !stdout) return null;
  return stdout.get_data();
}

/** Strip PKCS7 padding and a leading 32-byte SHA256 domain hash, then decode UTF-8. */
function finalizePlaintext(bytes) {
  if (!bytes || bytes.length === 0) return null;
  let end = bytes.length;
  const pad = bytes[end - 1];
  if (pad > 0 && pad <= 16 && pad <= end) end -= pad;
  let start = 0;
  // Chromium ≥ 10.12 prepends a 32-byte domain-hash; strip it when the leading
  // block carries non-printable bytes (a real cookie value is printable ASCII).
  if (end - start > 32) {
    for (let i = 0; i < 32; i++) {
      const b = bytes[i];
      if (b < 0x20 || b > 0x7e) {
        start = 32;
        break;
      }
    }
  }
  try {
    const value = decoder.decode(bytes.slice(start, end)).replace(/\0+$/, "");
    return value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Decrypt a Chromium `encrypted_value` given as a hex blob; returns the value or null. */
async function decryptChromiumValue(hexBlob) {
  const bytes = hexToBytes(hexBlob);
  if (!bytes || bytes.length < 3) return null;
  const prefix = String.fromCharCode(bytes[0], bytes[1], bytes[2]);

  if (prefix === "v10" || prefix === "v11") {
    let keyHex = CHROMIUM_V10_KEY_HEX;
    if (prefix === "v11") {
      const secret = await chromiumSafeStorageKey();
      if (!secret) return null;
      const derived = await deriveV11KeyHex(secret);
      if (!derived) return null;
      keyHex = derived;
    }
    const plain = await aesDecrypt(bytes.slice(3), keyHex);
    return finalizePlaintext(plain);
  }

  // No known prefix → the value is stored in plaintext.
  return finalizePlaintext(bytes);
}

/** All existing Chromium-family `Cookies` DB paths across roots and profiles. */
function listChromiumCookieDbs() {
  const configDir = GLib.get_user_config_dir();
  const paths = [];
  for (const root of CHROMIUM_ROOTS) {
    for (const profile of CHROMIUM_PROFILES) {
      const dbPath = GLib.build_filenamev([configDir, root, profile, "Cookies"]);
      if (GLib.file_test(dbPath, GLib.FileTest.EXISTS)) paths.push(dbPath);
    }
  }
  return paths;
}

/** All existing Firefox `cookies.sqlite` paths across profile dirs. */
function listFirefoxCookieDbs() {
  const base = GLib.build_filenamev([GLib.get_home_dir(), ".mozilla", "firefox"]);
  const paths = [];
  const dir = Gio.File.new_for_path(base);
  let enumerator;
  try {
    enumerator = dir.enumerate_children(
      "standard::name,standard::type",
      Gio.FileQueryInfoFlags.NONE,
      null,
    );
  } catch {
    return paths;
  }
  let info;
  while ((info = enumerator.next_file(null)) !== null) {
    const dbPath = GLib.build_filenamev([base, info.get_name(), "cookies.sqlite"]);
    if (GLib.file_test(dbPath, GLib.FileTest.EXISTS)) paths.push(dbPath);
  }
  return paths;
}

/**
 * Build the optional `cookies` port. Tries every Chromium-family profile (with
 * decryption) then every Firefox profile (plaintext), returning the first match.
 * Any failure at any step degrades to null; the cookie value is never logged.
 */
function makeCookies() {
  return {
    async getCookie(domain, name) {
      const like = `%${String(domain).replace(/[%_']/g, "")}%`;

      // Chromium family: encrypted_value needs decryption.
      const chromiumSql =
        `SELECT hex(encrypted_value) FROM cookies ` +
        `WHERE host_key LIKE ${sqlQuote(like)} AND name=${sqlQuote(name)} ` +
        `AND length(encrypted_value)>0 LIMIT 1;`;
      for (const dbPath of listChromiumCookieDbs()) {
        try {
          const hexBlob = await querySqlite(dbPath, chromiumSql);
          if (hexBlob) {
            const value = await decryptChromiumValue(hexBlob);
            if (value) return value;
          }
        } catch {
          // Try the next profile.
        }
      }

      // Firefox: plaintext value.
      const firefoxSql =
        `SELECT value FROM moz_cookies ` +
        `WHERE host LIKE ${sqlQuote(like)} AND name=${sqlQuote(name)} ` +
        `AND length(value)>0 LIMIT 1;`;
      for (const dbPath of listFirefoxCookieDbs()) {
        try {
          const value = await querySqlite(dbPath, firefoxSql);
          if (value) return value;
        } catch {
          // Try the next profile.
        }
      }

      return null;
    },
  };
}

/** Assemble the full port set the core requires, plus the optional cookies port. */
export function createPorts(gsettings) {
  return {
    fs: makeFs(),
    http: makeHttp(),
    clock: { now: () => new Date() },
    cache: makeCache(),
    settings: makeSettingsStore(gsettings),
    logger: makeLogger(),
    cookies: makeCookies(),
  };
}
