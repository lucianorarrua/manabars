import { describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { resolveThresholds } from "../src/config.js";
import { deriveCursorPlan, parseCursorUsage } from "../src/vendors/cursor/parser.js";
import { extractCursorUserId } from "../src/vendors/cursor/client.js";
import type { CursorUsageBundle } from "../src/vendors/cursor/client.js";
import {
  CURSOR_SESSION_COOKIE,
  CURSOR_STRIPE_USAGE_BASED,
  CURSOR_USAGE_HIGH,
  CURSOR_USAGE_USAGE_BASED,
  FIXED_NOW,
  makeCookies,
  makePorts,
} from "./fixtures.js";

const config = {
  providers: ["anthropic", "cursor"],
  minIntervalSec: 300,
};

describe("cursor provider (#22)", () => {
  it("emits an included-requests percent item with billing-cycle reset + plan", async () => {
    const { ports } = makePorts();
    const { cookies } = makeCookies(CURSOR_SESSION_COOKIE);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config,
    }).getSnapshot();

    const cursor = snapshot.providers.find((p) => p.provider === "cursor")!;
    expect(cursor.label).toBe("Cursor");
    expect(cursor.plan).toBe("Pro");
    expect(cursor.error).toBeNull();

    const requests = cursor.items.find((i) => i.id === "cursor:requests")!;
    expect(requests).toMatchObject({
      kind: "requests",
      display: "percent",
      usedPct: 30, // 150 of 500
      status: "ok",
    });
    // Billing cycle: startOfMonth 2026-07-01 → resets one calendar month later.
    expect(requests.resetsAt).toBe("2026-08-01T00:00:00.000Z");
    // A monthly pool has no fixed rolling window (no fabricated pace).
    expect(requests.windowSeconds).toBeNull();
  });

  it("sends the WorkosCursorSessionToken Cookie header and asks for the right cookie", async () => {
    const { ports, httpLog } = makePorts();
    const { cookies, cookieLog } = makeCookies(CURSOR_SESSION_COOKIE);
    await createManabars({
      ports: { ...ports, cookies },
      config: { ...config, providers: ["cursor"] },
    }).getSnapshot();

    expect(cookieLog.requests).toContainEqual({
      domain: "cursor.com",
      name: "WorkosCursorSessionToken",
    });
    const usage = httpLog.requests.find((r) => r.url.includes("cursor.com/api/usage"))!;
    expect(usage.headers?.Cookie).toBe(`WorkosCursorSessionToken=${CURSOR_SESSION_COOKIE}`);
    // The user id is parsed out of the cookie for the ?user= query param.
    expect(usage.url).toContain("user=user_fixture_123");
  });

  it("emits a usage-dollars amount item for usage-based accounts (no request cap)", async () => {
    const { ports } = makePorts({
      http: {
        get: async (request) => {
          if (request.url.includes("cursor.com/api/auth/stripe")) {
            return { status: 200, body: CURSOR_STRIPE_USAGE_BASED };
          }
          if (request.url.includes("cursor.com/api/usage")) {
            return { status: 200, body: CURSOR_USAGE_USAGE_BASED };
          }
          throw new Error(`unexpected get: ${request.url}`);
        },
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const { cookies } = makeCookies(CURSOR_SESSION_COOKIE);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config: { ...config, providers: ["cursor"] },
    }).getSnapshot();

    const cursor = snapshot.providers[0]!;
    expect(cursor.plan).toBe("Pro+");
    // Uncapped request pool → no requests item.
    expect(cursor.items.find((i) => i.id === "cursor:requests")).toBeUndefined();

    const usage = cursor.items.find((i) => i.id === "cursor:usage")!;
    expect(usage).toMatchObject({
      kind: "usage",
      display: "amount",
      unit: "USD",
      used: 12.5,
      limit: 20,
      usedPct: 63, // 12.5 of 20
      status: "ok",
    });
    expect(usage.resetsAt).toBe("2026-08-01T00:00:00.000Z");
  });

  it("degrades to error when no cookies port is present, snapshot intact", async () => {
    const { ports } = makePorts();
    // No cookies port passed at all.
    const snapshot = await createManabars({ ports, config }).getSnapshot();

    const cursor = snapshot.providers.find((p) => p.provider === "cursor")!;
    expect(cursor.status).toBe("error");
    expect(cursor.error).toContain("log in to cursor.com");
    expect(cursor.items).toEqual([]);
    // A sibling provider is untouched.
    const anthropic = snapshot.providers.find((p) => p.provider === "anthropic")!;
    expect(anthropic.status).not.toBe("error");
    expect(anthropic.items.length).toBeGreaterThan(0);
  });

  it("degrades to error when the cookie is absent (no live session)", async () => {
    const { ports } = makePorts();
    const { cookies } = makeCookies(null);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config,
    }).getSnapshot();

    const cursor = snapshot.providers.find((p) => p.provider === "cursor")!;
    expect(cursor.status).toBe("error");
    expect(cursor.error).toContain("no cursor.com session");
    expect(cursor.error).toContain("log in to cursor.com");
  });

  it("degrades to error with an actionable message on an expired session (401)", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 401, body: "unauthorized" }),
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const { cookies } = makeCookies(CURSOR_SESSION_COOKIE);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config: { ...config, providers: ["cursor"] },
    }).getSnapshot();

    const cursor = snapshot.providers[0]!;
    expect(cursor.status).toBe("error");
    // An expired session is AC4's primary trigger: guide the user to log in.
    expect(cursor.error).toContain("log in to cursor.com");
  });

  it("degrades to error on a non-auth HTTP failure (500)", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 500, body: "boom" }),
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const { cookies } = makeCookies(CURSOR_SESSION_COOKIE);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config: { ...config, providers: ["cursor"] },
    }).getSnapshot();

    const cursor = snapshot.providers[0]!;
    expect(cursor.status).toBe("error");
    expect(cursor.error).toContain("HTTP 500");
  });

  it("degrades to error on malformed JSON", async () => {
    const { ports } = makePorts({
      http: {
        get: async () => ({ status: 200, body: "not json {" }),
        post: async () => {
          throw new Error("no post expected");
        },
      },
    });
    const { cookies } = makeCookies(CURSOR_SESSION_COOKIE);
    const snapshot = await createManabars({
      ports: { ...ports, cookies },
      config: { ...config, providers: ["cursor"] },
    }).getSnapshot();

    const cursor = snapshot.providers[0]!;
    expect(cursor.status).toBe("error");
    expect(cursor.error).toContain("not valid JSON");
  });

  it("parser derives status from thresholds when the pool is in the warn band", () => {
    const raw: CursorUsageBundle = {
      usage: JSON.parse(CURSOR_USAGE_HIGH),
      membership: { membershipType: "ultra" },
    };
    const items = parseCursorUsage(raw, resolveThresholds(), FIXED_NOW);
    const requests = items.find((i) => i.id === "cursor:requests")!;
    expect(requests.usedPct).toBe(90);
    expect(requests.status).toBe("warn"); // default warn at 80%
    expect(deriveCursorPlan("ultra")).toBe("Ultra");
  });

  it("maps membership tiers to display plans and parses the cookie user id", () => {
    expect(deriveCursorPlan("free")).toBe("Hobby");
    expect(deriveCursorPlan("pro")).toBe("Pro");
    expect(deriveCursorPlan("pro_plus")).toBe("Pro+");
    expect(deriveCursorPlan("ultra")).toBe("Ultra");
    expect(deriveCursorPlan(null)).toBeNull();
    expect(extractCursorUserId("abc123::jwt.token")).toBe("abc123");
    expect(extractCursorUserId("abc123%3A%3Ajwt.token")).toBe("abc123");
    expect(extractCursorUserId("no-separator")).toBeNull();
  });
});
