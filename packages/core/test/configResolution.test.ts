import { afterEach, describe, expect, it } from "vitest";
import { createManabars } from "../src/index.js";
import { DEFAULT_CREDENTIAL_PATHS } from "../src/config.js";
import type { Ports } from "../src/ports.js";
import { PROVIDER_BUILDERS } from "../src/vendors/registry.js";
import type { ProviderContext } from "../src/vendors/types.js";
import { ANTHROPIC_CREDENTIALS, makePorts, OPENAI_CREDENTIALS } from "./fixtures.js";

/**
 * Config resolution (open `credentialPaths` map + per-provider `apiKeys`) is
 * asserted through the public API (`createManabars` + `getSnapshot`) with mocked
 * ports (#17 AC). A throwaway spy adapter records the `ProviderContext` the core
 * hands it, so we observe exactly what each provider receives.
 */

const SPY = "spy-provider";

/**
 * Register the spy adapter (keyed by {@link SPY}); it records every
 * `ProviderContext` the core builds it with. Removed again in `afterEach`.
 */
function registerSpy(): ProviderContext[] {
  const contexts: ProviderContext[] = [];
  PROVIDER_BUILDERS[SPY] = async (ctx) => {
    contexts.push(ctx);
    return {
      provider: SPY,
      label: SPY,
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

/**
 * A filesystem port that records the paths it reads and returns the given
 * credentials, so a test can assert which credential path a provider resolved.
 */
function readPathTracker(ports: Ports, credentials: string): { fs: Ports["fs"]; readPaths: string[] } {
  const readPaths: string[] = [];
  return {
    readPaths,
    fs: {
      readFile: async (path: string) => {
        readPaths.push(path);
        return credentials;
      },
      writeFile: ports.fs.writeFile,
      rename: ports.fs.rename,
    },
  };
}

afterEach(() => {
  delete PROVIDER_BUILDERS[SPY];
});

describe("config resolution — open credentialPaths map (#17)", () => {
  it("passes an override keyed by any provider name to the adapter", async () => {
    const contexts = registerSpy();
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
    const { ports } = makePorts();
    const { fs, readPaths } = readPathTracker(ports, ANTHROPIC_CREDENTIALS);

    await createManabars({
      ports: { ...ports, fs },
      config: { providers: ["anthropic"], minIntervalSec: 300 },
    }).getSnapshot();

    expect(readPaths).toContain(DEFAULT_CREDENTIAL_PATHS.anthropic);
  });

  it("preserves the openai default path when no override is given", async () => {
    const { ports } = makePorts();
    const { fs, readPaths } = readPathTracker(ports, OPENAI_CREDENTIALS);

    await createManabars({
      ports: { ...ports, fs },
      config: { providers: ["openai"], minIntervalSec: 300 },
    }).getSnapshot();

    expect(readPaths).toContain(DEFAULT_CREDENTIAL_PATHS.openai);
  });
});

describe("config resolution — per-provider apiKeys (#17)", () => {
  it("passes the configured apiKey to the adapter via its build context", async () => {
    const contexts = registerSpy();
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
    const contexts = registerSpy();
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
