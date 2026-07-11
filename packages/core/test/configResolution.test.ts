import { afterEach, describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { DEFAULT_CREDENTIAL_PATHS } from "../src/config.js";
import { PROVIDER_BUILDERS } from "../src/vendors/registry.js";
import type { ProviderContext } from "../src/vendors/types.js";
import { makePorts } from "./fixtures.js";

/**
 * Config resolution (open `credentialPaths` map + per-provider `apiKeys`) is
 * asserted through the public API (`createManabars` + `getSnapshot`) with mocked
 * ports (#17 AC). A throwaway spy adapter records the `ProviderContext` the core
 * hands it, so we observe exactly what each provider receives.
 */

const SPY = "spy-provider";

/** Register a spy adapter under `name`; it records every context it's built with. */
function registerSpy(name: string): ProviderContext[] {
  const contexts: ProviderContext[] = [];
  PROVIDER_BUILDERS[name] = async (ctx) => {
    contexts.push(ctx);
    return {
      provider: name,
      label: name,
      plan: null,
      items: [],
      status: "ok",
      stale: false,
      fetchedAt: ctx.ports.clock.now().toISOString(),
      error: null,
    };
  };
  return contexts;
}

afterEach(() => {
  delete PROVIDER_BUILDERS[SPY];
});

describe("config resolution — open credentialPaths map (#17)", () => {
  it("passes an override keyed by any provider name to the adapter", async () => {
    const contexts = registerSpy(SPY);
    const { ports } = makePorts();

    await createManabars({
      ports,
      config: {
        providers: [SPY],
        credentialPaths: { [SPY]: "/opt/spy/creds.json" },
        minIntervalSec: 300,
      },
    }).getSnapshot();

    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.credentialPath).toBe("/opt/spy/creds.json");
  });

  it("preserves the anthropic default path when no override is given", async () => {
    const readPaths: string[] = [];
    const { ports } = makePorts();
    const fs = {
      readFile: async (path: string) => {
        readPaths.push(path);
        return (await import("./fixtures.js")).ANTHROPIC_CREDENTIALS;
      },
      writeFile: ports.fs.writeFile,
      rename: ports.fs.rename,
    };

    await createManabars({
      ports: { ...ports, fs },
      config: { providers: ["anthropic"], minIntervalSec: 300 },
    }).getSnapshot();

    expect(readPaths).toContain(DEFAULT_CREDENTIAL_PATHS.anthropic);
  });

  it("preserves the openai default path when no override is given", async () => {
    const readPaths: string[] = [];
    const { ports } = makePorts();
    const fs = {
      readFile: async (path: string) => {
        readPaths.push(path);
        return (await import("./fixtures.js")).OPENAI_CREDENTIALS;
      },
      writeFile: ports.fs.writeFile,
      rename: ports.fs.rename,
    };

    await createManabars({
      ports: { ...ports, fs },
      config: { providers: ["openai"], minIntervalSec: 300 },
    }).getSnapshot();

    expect(readPaths).toContain(DEFAULT_CREDENTIAL_PATHS.openai);
  });
});

describe("config resolution — per-provider apiKeys (#17)", () => {
  it("passes the configured apiKey to the adapter via its build context", async () => {
    const contexts = registerSpy(SPY);
    const { ports } = makePorts();

    await createManabars({
      ports,
      config: {
        providers: [SPY],
        credentialPaths: { [SPY]: "/opt/spy/creds.json" },
        apiKeys: { [SPY]: "sk-spy-123" },
        minIntervalSec: 300,
      },
    }).getSnapshot();

    expect(contexts[0]!.apiKey).toBe("sk-spy-123");
  });

  it("leaves apiKey undefined when none is configured for the provider", async () => {
    const contexts = registerSpy(SPY);
    const { ports } = makePorts();

    await createManabars({
      ports,
      config: {
        providers: [SPY],
        credentialPaths: { [SPY]: "/opt/spy/creds.json" },
        apiKeys: { other: "sk-other" },
        minIntervalSec: 300,
      },
    }).getSnapshot();

    expect(contexts[0]!.apiKey).toBeUndefined();
  });
});
