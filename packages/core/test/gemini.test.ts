import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import type { Ports } from "../src/ports.js";
import {
  ANTHROPIC_CREDENTIALS,
  ANTHROPIC_USAGE,
  FIXED_NOW,
  GOOGLE_CREDENTIALS,
  GOOGLE_CREDENTIALS_EXPIRED,
  GOOGLE_LOAD,
  GOOGLE_LOAD_ULTRA,
  GOOGLE_QUOTA,
  GOOGLE_QUOTA_HIGH,
  makePorts,
} from "./fixtures.js";

const GOOGLE_PATH = "~/.gemini/oauth_creds.json";
const googleConfig = { providers: ["google"], minIntervalSec: 300 };

const GOOGLE_REFRESH = JSON.stringify({
  access_token: "new-google-access",
  id_token: "new-google-id",
  expires_in: 3600,
  scope: "https://www.googleapis.com/auth/cloud-platform",
  token_type: "Bearer",
  // Google omits refresh_token on a refresh grant — the old one must survive.
});

describe("gemini/google provider (#19)", () => {
  it("emits the aggregate daily window with usedPct, resetsAt, windowSeconds + pace", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();

    const google = snapshot.providers.find((p) => p.provider === "google")!;
    expect(google.label).toBe("Gemini");

    const daily = google.items.find((i) => i.id === "google:daily")!;
    expect(daily).toMatchObject({ kind: "daily", display: "percent", usedPct: 30, model: null });
    expect(daily.resetsAt).toBe("2026-07-10T00:00:00Z");
    expect(daily.windowSeconds).toBe(24 * 60 * 60);
    // Pace is computed by the core from resetsAt + windowSeconds + now.
    expect(daily.pace).not.toBeNull();
  });

  it("emits per-model daily items with stable ids when reported", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();
    const google = snapshot.providers.find((p) => p.provider === "google")!;
    const byId = new Map(google.items.map((i) => [i.id, i]));

    const pro = byId.get("google:daily:gemini-2.5-pro")!;
    expect(pro).toMatchObject({ kind: "daily", usedPct: 45, model: "gemini-2.5-pro", scope: "gemini-2.5-pro" });
    expect(pro.label).toBe("Daily · gemini-2.5-pro");
    expect(byId.get("google:daily:gemini-2.5-flash")!.usedPct).toBe(10);
  });

  it("populates the plan tier from loadCodeAssist (Google AI Pro → AI Pro)", async () => {
    const { ports } = makePorts();
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();
    expect(snapshot.providers.find((p) => p.provider === "google")!.plan).toBe("AI Pro");
  });

  it("rolls status up to the worst item and maps the Ultra tier", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async (request) => {
          if (request.url.includes("retrieveUserQuota")) return { status: 200, body: GOOGLE_QUOTA_HIGH };
          if (request.url.includes("loadCodeAssist")) return { status: 200, body: GOOGLE_LOAD_ULTRA };
          throw new Error(`unexpected http post: ${request.url}`);
        },
      },
    });
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();
    const google = snapshot.providers.find((p) => p.provider === "google")!;

    expect(google.plan).toBe("AI Ultra");
    expect(google.items.find((i) => i.id === "google:daily")!.usedPct).toBe(100);
    expect(google.status).toBe("exhausted");
  });

  it("keeps quota items and nulls the plan when loadCodeAssist fails (best-effort tier)", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          throw new Error(`unexpected http get: ${request.url}`);
        },
        post: async (request) => {
          if (request.url.includes("retrieveUserQuota")) return { status: 200, body: GOOGLE_QUOTA };
          // A tier-endpoint hiccup must NOT blank the quota bars.
          if (request.url.includes("loadCodeAssist")) return { status: 503, body: "unavailable" };
          throw new Error(`unexpected http post: ${request.url}`);
        },
      },
    });
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();
    const google = snapshot.providers.find((p) => p.provider === "google")!;

    expect(google.status).not.toBe("error");
    expect(google.plan).toBeNull();
    expect(google.items.find((i) => i.id === "google:daily")!.usedPct).toBe(30);
    expect(google.items.find((i) => i.id === "google:daily:gemini-2.5-pro")).toBeTruthy();
  });

  it("infers the next-UTC-midnight reset when the bucket omits resetTime", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => {
          throw new Error("unexpected http get");
        },
        post: async (request) => {
          if (request.url.includes("retrieveUserQuota")) {
            return { status: 200, body: JSON.stringify({ buckets: [{ tokenType: "REQUESTS", remainingFraction: 0.5 }] }) };
          }
          if (request.url.includes("loadCodeAssist")) return { status: 200, body: GOOGLE_LOAD };
          throw new Error(`unexpected http post: ${request.url}`);
        },
      },
    });
    const snapshot = await createManabars({ ports, config: googleConfig }).getSnapshot();
    const daily = snapshot.providers[0]!.items.find((i) => i.id === "google:daily")!;
    expect(daily.resetsAt).toBe("2026-07-10T00:00:00.000Z");
    expect(daily.usedPct).toBe(50);
  });

  it("fetches usage with the access token as a Bearer", async () => {
    const { ports, httpLog } = makePorts();
    await createManabars({ ports, config: googleConfig }).getSnapshot();

    const req = httpLog.requests.find((r) => r.url.includes("retrieveUserQuota"))!;
    expect(req.url).toBe("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota");
    expect(req.headers?.Authorization).toBe("Bearer fixture-google-access-token");
  });
});

interface Harness {
  ports: Ports;
  files: Map<string, string>;
  writes: string[];
  renames: { from: string; to: string }[];
  posts: string[];
  usageAuth: string[];
  logLine: () => string;
}

/** A files/writes/renames/posts capturing harness (mirrors refresh.test.ts). */
function harness(seed: Record<string, string>): Harness {
  const files = new Map(Object.entries(seed));
  const writes: string[] = [];
  const renames: { from: string; to: string }[] = [];
  const posts: string[] = [];
  const usageAuth: string[] = [];
  const logs: unknown[] = [];
  const record = (...args: unknown[]) => logs.push(...args);

  const ports: Ports = {
    fs: {
      readFile: async (path) => {
        const content = files.get(path);
        if (content === undefined) throw new Error(`no such file: ${path}`);
        return content;
      },
      writeFile: async (path, data) => {
        writes.push(path);
        files.set(path, data);
      },
      rename: async (from, to) => {
        renames.push({ from, to });
        const content = files.get(from);
        if (content === undefined) throw new Error(`rename source missing: ${from}`);
        files.set(to, content);
        files.delete(from);
      },
    },
    http: {
      get: async (request) => {
        throw new Error(`unexpected get: ${request.url}`);
      },
      post: async (request) => {
        posts.push(request.url);
        if (request.url.includes("oauth2.googleapis.com")) return { status: 200, body: GOOGLE_REFRESH };
        if (request.url.includes("retrieveUserQuota")) {
          usageAuth.push(request.headers?.Authorization ?? "");
          return { status: 200, body: GOOGLE_QUOTA };
        }
        if (request.url.includes("loadCodeAssist")) return { status: 200, body: GOOGLE_LOAD };
        throw new Error(`unexpected post: ${request.url}`);
      },
    },
    clock: { now: () => FIXED_NOW },
    cache: { get: async () => null, set: async () => {} },
    settings: { get: async () => null, set: async () => {} },
    logger: { debug: record, info: record, warn: record, error: record },
  };

  return { ports, files, writes, renames, posts, usageAuth, logLine: () => logs.join(" ") };
}

describe("gemini token refresh + atomic write-back (#19)", () => {
  it("refreshes an expired token and fetches usage with the new one", async () => {
    const h = harness({ [GOOGLE_PATH]: GOOGLE_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: googleConfig }).getSnapshot();

    expect(h.posts).toContain("https://oauth2.googleapis.com/token");
    expect(h.usageAuth).toContain("Bearer new-google-access");
  });

  it("writes the refreshed credentials back atomically, preserving unknown fields", async () => {
    const h = harness({ [GOOGLE_PATH]: GOOGLE_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: googleConfig }).getSnapshot();

    // The only durable write goes through a temp sibling then a rename.
    expect(h.writes).toEqual([`${GOOGLE_PATH}.tmp`]);
    expect(h.renames).toEqual([{ from: `${GOOGLE_PATH}.tmp`, to: GOOGLE_PATH }]);

    const persisted = JSON.parse(h.files.get(GOOGLE_PATH)!);
    expect(persisted.access_token).toBe("new-google-access");
    // Google omits refresh_token on refresh → the existing one must survive.
    expect(persisted.refresh_token).toBe("old-google-refresh-token");
    expect(persisted.expiry_date).toBe(FIXED_NOW.getTime() + 3600 * 1000);
    // Non-token fields survive the merge (ADR 0002).
    expect(persisted.scope).toBe("https://www.googleapis.com/auth/cloud-platform");
    expect(persisted.token_type).toBe("Bearer");
  });

  it("does not refresh or write when the token is valid", async () => {
    const h = harness({ [GOOGLE_PATH]: GOOGLE_CREDENTIALS });
    await createManabars({ ports: h.ports, config: googleConfig }).getSnapshot();

    // Only the two usage POSTs — no refresh POST, no file write.
    expect(h.posts).toEqual([
      "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota",
      "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
    ]);
    expect(h.writes).toEqual([]);
    expect(h.renames).toEqual([]);
    expect(h.usageAuth).toContain("Bearer fixture-google-access-token");
  });

  it("never writes token values to the logs", async () => {
    const h = harness({ [GOOGLE_PATH]: GOOGLE_CREDENTIALS_EXPIRED });
    await createManabars({ ports: h.ports, config: googleConfig }).getSnapshot();

    const logged = h.logLine();
    for (const secret of [
      "stale-google-access-token",
      "old-google-refresh-token",
      "new-google-access",
      "new-google-id",
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe("gemini failure paths degrade to a provider error (#19)", () => {
  const withSibling = { providers: ["google", "anthropic"], minIntervalSec: 300 };

  async function snapshotWith(ports: Ports) {
    return createManabars({ ports, config: withSibling }).getSnapshot();
  }

  function expectGoogleErrorSnapshotIntact(snapshot: Awaited<ReturnType<typeof snapshotWith>>) {
    const google = snapshot.providers.find((p) => p.provider === "google")!;
    expect(google.status).toBe("error");
    expect(google.error).toBeTruthy();
    expect(google.items).toEqual([]);
    // A sibling provider is unaffected — one broken provider never blanks the snapshot.
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;
    expect(anthropic.status).not.toBe("error");
    expect(anthropic.items.length).toBeGreaterThan(0);
  }

  it("missing credentials → error", async () => {
    const { ports } = makePorts({
      fs: {
        readFile: async (path) => {
          if (path.includes(".claude")) return ANTHROPIC_CREDENTIALS;
          throw new Error(`no such file: ${path}`);
        },
        writeFile: async () => {},
        rename: async () => {},
      },
    });
    expectGoogleErrorSnapshotIntact(await snapshotWith(ports));
  });

  it("refresh HTTP non-200 → error", async () => {
    const { ports } = makePorts({
      fs: {
        readFile: async (path) => {
          if (path.includes(".claude")) return ANTHROPIC_CREDENTIALS;
          if (path.includes(".gemini")) return GOOGLE_CREDENTIALS_EXPIRED;
          throw new Error(`no such file: ${path}`);
        },
        writeFile: async () => {},
        rename: async () => {},
      },
      http: {
        get: async (request) => {
          if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
          throw new Error(`unexpected get: ${request.url}`);
        },
        post: async (request) => {
          if (request.url.includes("oauth2.googleapis.com")) return { status: 401, body: "nope" };
          throw new Error(`unexpected post: ${request.url}`);
        },
      },
    });
    expectGoogleErrorSnapshotIntact(await snapshotWith(ports));
  });

  it("retrieveUserQuota HTTP non-200 → error", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
          throw new Error(`unexpected get: ${request.url}`);
        },
        post: async (request) => {
          if (request.url.includes("retrieveUserQuota")) return { status: 500, body: "boom" };
          throw new Error(`unexpected post: ${request.url}`);
        },
      },
    });
    expectGoogleErrorSnapshotIntact(await snapshotWith(ports));
  });

  it("malformed retrieveUserQuota JSON → error", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("anthropic.com")) return { status: 200, body: ANTHROPIC_USAGE };
          throw new Error(`unexpected get: ${request.url}`);
        },
        post: async (request) => {
          if (request.url.includes("retrieveUserQuota")) return { status: 200, body: "{not json" };
          throw new Error(`unexpected post: ${request.url}`);
        },
      },
    });
    expectGoogleErrorSnapshotIntact(await snapshotWith(ports));
  });
});
