import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION } from "@manabars/core";
import { presentWidget } from "@manabars/presenter";
import type { SidecarEnvelope } from "../src/envelope.js";
import { main } from "../src/main.js";
import { cachedAnthropic, makePorts, NOW } from "./fixtures.js";

/** Run `main`, capturing stdout, and return the code + parsed envelope. */
async function run(argv: string[], ports = makePorts()) {
  let out = "";
  const code = await main(argv, {}, ports, (chunk) => {
    out += chunk;
  });
  return { code, out, ports };
}

describe("main — envelope", () => {
  it("emits a well-formed { version, snapshot, view } envelope and exits 0", async () => {
    const { code, out } = await run(
      ["--providers", "anthropic", "--principal-provider", "anthropic"],
      makePorts({ cachedProviders: [cachedAnthropic()] }),
    );

    expect(code).toBe(0);
    // Exactly one JSON object, newline-terminated.
    expect(out.endsWith("\n")).toBe(true);
    const envelope = JSON.parse(out) as SidecarEnvelope;

    expect(envelope.version).toBe(CONTRACT_VERSION);
    expect(envelope.snapshot.version).toBe(CONTRACT_VERSION);
    expect(envelope.snapshot.providers).toHaveLength(1);
    expect(envelope.snapshot.providers[0]?.provider).toBe("anthropic");
    expect(envelope.view.orb).toBeDefined();
    expect(envelope.view.popup.providers).toHaveLength(1);
  });

  it("defaults the envelope locale to English when --locale is absent", async () => {
    const { out } = await run(
      ["--providers", "anthropic"],
      makePorts({ cachedProviders: [cachedAnthropic()] }),
    );
    const envelope = JSON.parse(out) as SidecarEnvelope;
    expect(envelope.locale).toBe("en");
    // …and the baked view is English, matching the echoed locale.
    expect(envelope.view.popup.refreshLabel).toBe("Refresh all");
  });

  it("threads --locale through to both the echoed locale and the baked view", async () => {
    const { out } = await run(
      ["--providers", "anthropic", "--locale", "es"],
      makePorts({ cachedProviders: [cachedAnthropic()] }),
    );
    const envelope = JSON.parse(out) as SidecarEnvelope;
    expect(envelope.locale).toBe("es");
    expect(envelope.view.popup.refreshLabel).toBe("Actualizar todo");
  });

  it("serves the cached provider with no network (cache hit within interval)", async () => {
    const { out, ports } = await run(
      ["--providers", "anthropic"],
      makePorts({ cachedProviders: [cachedAnthropic()] }),
    );

    expect(ports.httpCalls).toHaveLength(0);
    const envelope = JSON.parse(out) as SidecarEnvelope;
    expect(envelope.snapshot.providers[0]?.stale).toBe(false);
    expect(envelope.snapshot.providers[0]?.plan).toBe("Pro");
  });

  it("`view` is exactly what the presenter produces for the snapshot", async () => {
    const argv = [
      "--providers",
      "anthropic",
      "--principal-provider",
      "anthropic",
      "--orb-window",
      "weekly",
      "--panel-mode",
      "compact",
      "--time-zone",
      "America/Argentina/Buenos_Aires",
      "--locale",
      "es",
    ];
    const { out } = await run(argv, makePorts({ cachedProviders: [cachedAnthropic()] }));
    const envelope = JSON.parse(out) as SidecarEnvelope;

    const expected = presentWidget(envelope.snapshot, {
      principalProvider: "anthropic",
      panelMode: "compact",
      orbWindow: "weekly",
      timeZone: "America/Argentina/Buenos_Aires",
      locale: "es",
      // main presents against the snapshot's own instant.
      now: new Date(envelope.snapshot.generatedAt),
    });
    expect(envelope.view).toEqual(expected);
  });

  it("presents against the snapshot instant (generatedAt === clock.now)", async () => {
    const { out } = await run(
      ["--providers", "anthropic"],
      makePorts({ cachedProviders: [cachedAnthropic()], now: NOW }),
    );
    const envelope = JSON.parse(out) as SidecarEnvelope;
    expect(envelope.snapshot.generatedAt).toBe(NOW.toISOString());
  });
});

describe("main — fail-soft", () => {
  it("still emits an envelope and exits 0 when a provider errors (no cache, no creds)", async () => {
    const { code, out, ports } = await run(["--providers", "anthropic"], makePorts());

    expect(code).toBe(0);
    const envelope = JSON.parse(out) as SidecarEnvelope;
    const provider = envelope.snapshot.providers[0];
    expect(provider?.status).toBe("error");
    expect(envelope.view.popup.providers[0]?.errorText).toBeTruthy();
    // fail-soft is logged to stderr (the logger port), never stdout.
    expect(ports.logs.some((l) => l.level === "warn")).toBe(true);
  });

  it("emits an empty-but-valid envelope when no providers are configured", async () => {
    const { code, out } = await run([]);
    expect(code).toBe(0);
    const envelope = JSON.parse(out) as SidecarEnvelope;
    expect(envelope.snapshot.providers).toHaveLength(0);
    expect(envelope.view.popup.providers).toHaveLength(0);
  });
});

describe("main — refresh", () => {
  it("--refresh forces a fetch past the cache; a failed fetch falls back to stale cache", async () => {
    const { code, out, ports } = await run(
      ["--providers", "anthropic", "--refresh", "anthropic"],
      makePorts({ cachedProviders: [cachedAnthropic()] }),
    );

    expect(code).toBe(0);
    const provider = JSON.parse(out).snapshot.providers[0];
    // Forced past the interval, the fetch was attempted and failed → stale cache.
    expect(provider.stale).toBe(true);
    expect(provider.error).toBeTruthy();
  });
});

describe("main — exit codes", () => {
  it("returns non-zero and logs to stderr on a catastrophic emit failure", async () => {
    const ports = makePorts({ cachedProviders: [cachedAnthropic()] });
    const code = await main(["--providers", "anthropic"], {}, ports, () => {
      throw new Error("stdout is closed");
    });

    expect(code).toBe(1);
    expect(ports.logs.some((l) => l.level === "error")).toBe(true);
  });
});
