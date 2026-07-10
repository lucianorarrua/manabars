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

/** Assemble the full port set the core requires. */
export function createPorts(gsettings) {
  return {
    fs: makeFs(),
    http: makeHttp(),
    clock: { now: () => new Date() },
    cache: makeCache(),
    settings: makeSettingsStore(gsettings),
    logger: makeLogger(),
  };
}
