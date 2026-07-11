import { describe, expect, it } from "vitest";
import { parseConfig, resolveCacheDir } from "../src/config.js";

const CTX = { platform: "linux" as NodeJS.Platform, home: "/home/u" };
const parse = (argv: string[], env: NodeJS.ProcessEnv = {}) => parseConfig(argv, env);

describe("parseConfig — providers & refresh", () => {
  it("reads a comma list from a flag", () => {
    expect(parse(["--providers", "anthropic,openai"]).core.providers).toEqual([
      "anthropic",
      "openai",
    ]);
  });

  it("reads providers from env when no flag is given", () => {
    expect(parse([], { MANABARS_PROVIDERS: "openai, google" }).core.providers).toEqual([
      "openai",
      "google",
    ]);
  });

  it("flag wins over env", () => {
    const cfg = parse(["--providers", "anthropic"], { MANABARS_PROVIDERS: "openai" });
    expect(cfg.core.providers).toEqual(["anthropic"]);
  });

  it("parses the force-refresh list", () => {
    expect(parse(["--refresh", "anthropic,openai"]).refresh).toEqual(["anthropic", "openai"]);
    expect(parse([], { MANABARS_REFRESH: "google" }).refresh).toEqual(["google"]);
  });

  it("defaults refresh to empty", () => {
    expect(parse(["--providers", "anthropic"]).refresh).toEqual([]);
  });
});

describe("parseConfig — credential paths & api keys", () => {
  it("collects repeatable --credential-path provider=path pairs", () => {
    const cfg = parse([
      "--credential-path",
      "anthropic=/a/creds.json",
      "--credential-path",
      "openai=/o/auth.json",
    ]);
    expect(cfg.core.credentialPaths).toEqual({
      anthropic: "/a/creds.json",
      openai: "/o/auth.json",
    });
  });

  it("reads credential paths from prefixed env, flag overriding per provider", () => {
    const cfg = parse(["--credential-path", "anthropic=/flag.json"], {
      MANABARS_CREDENTIAL_PATH_ANTHROPIC: "/env.json",
      MANABARS_CREDENTIAL_PATH_OPENAI: "/o.json",
    });
    expect(cfg.core.credentialPaths).toEqual({
      anthropic: "/flag.json",
      openai: "/o.json",
    });
  });

  it("omits credentialPaths entirely when none provided", () => {
    expect(parse(["--providers", "anthropic"]).core.credentialPaths).toBeUndefined();
  });

  it("reads api keys from env only (never a flag)", () => {
    const cfg = parse([], {
      MANABARS_API_KEY_OPENROUTER: "sk-abc",
      MANABARS_API_KEY_ZAI: "zk-xyz",
    });
    expect(cfg.core.apiKeys).toEqual({ openrouter: "sk-abc", zai: "zk-xyz" });
  });
});

describe("parseConfig — thresholds", () => {
  it("passes only the thresholds provided (partial)", () => {
    const cfg = parse(["--warn-pct", "70", "--exhausted-pct", "90"]);
    expect(cfg.core.thresholds).toEqual({ warnPct: 70, exhaustedPct: 90 });
  });

  it("omits thresholds when none provided (core uses its defaults)", () => {
    expect(parse([]).core.thresholds).toBeUndefined();
  });

  it("rejects out-of-range / non-numeric pct values", () => {
    expect(parse(["--warn-pct", "150"]).core.thresholds).toBeUndefined();
    expect(parse(["--warn-pct", "abc"]).core.thresholds).toBeUndefined();
  });

  it("reads pace tolerance from env", () => {
    expect(parse([], { MANABARS_PACE_TOLERANCE_PCT: "7" }).core.thresholds).toEqual({
      paceTolerancePct: 7,
    });
  });
});

describe("parseConfig — interval", () => {
  it("defaults min interval to 300s", () => {
    expect(parse([]).core.minIntervalSec).toBe(300);
  });

  it("parses a valid interval and falls back on garbage", () => {
    expect(parse(["--min-interval-sec", "600"]).core.minIntervalSec).toBe(600);
    expect(parse(["--min-interval-sec", "-5"]).core.minIntervalSec).toBe(300);
    expect(parse(["--min-interval-sec", "nope"]).core.minIntervalSec).toBe(300);
  });
});

describe("parseConfig — ui", () => {
  it("defaults principal provider to the first provider", () => {
    expect(parse(["--providers", "openai,anthropic"]).ui.principalProvider).toBe("openai");
  });

  it("honors an explicit principal provider", () => {
    const cfg = parse(["--providers", "openai,anthropic", "--principal-provider", "anthropic"]);
    expect(cfg.ui.principalProvider).toBe("anthropic");
  });

  it("falls back to defaults on an unknown panel mode / orb window", () => {
    const cfg = parse(["--panel-mode", "bogus", "--orb-window", "yearly"]);
    expect(cfg.ui.panelMode).toBe("icon-percent");
    expect(cfg.ui.orbWindow).toBe("session");
  });

  it("accepts valid enum values", () => {
    const cfg = parse(["--panel-mode", "compact", "--orb-window", "weekly"]);
    expect(cfg.ui.panelMode).toBe("compact");
    expect(cfg.ui.orbWindow).toBe("weekly");
  });

  it("omits optional timeZone/locale when absent", () => {
    const cfg = parse([]);
    expect(cfg.ui.timeZone).toBeUndefined();
    expect(cfg.ui.locale).toBeUndefined();
  });

  it("reads timeZone/locale from flags", () => {
    const cfg = parse(["--time-zone", "America/New_York", "--locale", "en"]);
    expect(cfg.ui.timeZone).toBe("America/New_York");
    expect(cfg.ui.locale).toBe("en");
  });
});

describe("resolveCacheDir", () => {
  it("uses an explicit --cache-dir", () => {
    expect(resolveCacheDir(["--cache-dir", "/var/cache/mb"], {}, CTX)).toBe("/var/cache/mb");
  });

  it("uses MANABARS_CACHE_DIR from env", () => {
    expect(resolveCacheDir([], { MANABARS_CACHE_DIR: "/env/cache" }, CTX)).toBe("/env/cache");
  });

  it("prefers the flag over env", () => {
    expect(resolveCacheDir(["--cache-dir", "/flag"], { MANABARS_CACHE_DIR: "/env" }, CTX)).toBe(
      "/flag",
    );
  });

  it("derives an XDG default on linux", () => {
    expect(resolveCacheDir([], {}, CTX)).toBe("/home/u/.cache/manabars");
    expect(resolveCacheDir([], { XDG_CACHE_HOME: "/xdg" }, CTX)).toBe("/xdg/manabars");
  });

  it("derives a LOCALAPPDATA default on win32", () => {
    const ctx = { platform: "win32" as NodeJS.Platform, home: "C:\\Users\\u" };
    expect(resolveCacheDir([], { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }, ctx)).toBe(
      "C:\\Users\\u\\AppData\\Local\\manabars\\cache",
    );
  });

  it("derives a Caches default on darwin", () => {
    const ctx = { platform: "darwin" as NodeJS.Platform, home: "/Users/u" };
    expect(resolveCacheDir([], {}, ctx)).toBe("/Users/u/Library/Caches/manabars");
  });
});

describe("parseConfig — flag syntax", () => {
  it("accepts --flag=value form", () => {
    expect(parse(["--providers=anthropic"]).core.providers).toEqual(["anthropic"]);
  });

  it("ignores unknown flags (forward-compatible)", () => {
    expect(() => parse(["--future-flag", "x", "--providers", "openai"])).not.toThrow();
    expect(parse(["--future-flag", "x", "--providers", "openai"]).core.providers).toEqual([
      "openai",
    ]);
  });
});
