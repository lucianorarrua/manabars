import { buildAnthropicProvider } from "./anthropic/index.js";
import { buildCopilotProvider } from "./copilot/index.js";
import { buildCursorProvider } from "./cursor/index.js";
import { buildGoogleProvider } from "./google/index.js";
import { buildOpenAIProvider } from "./openai/index.js";
import { buildOpenRouterProvider } from "./openrouter/index.js";
import { buildZaiProvider } from "./zai/index.js";
import type { ProviderBuilder } from "./types.js";

/**
 * Per-provider adapters, keyed by provider name. All provider-specific
 * request/response knowledge is isolated here (and under each `vendors/<name>/`),
 * so an endpoint change is localized.
 */
export const PROVIDER_BUILDERS: Record<string, ProviderBuilder> = {
  anthropic: buildAnthropicProvider,
  copilot: buildCopilotProvider,
  cursor: buildCursorProvider,
  google: buildGoogleProvider,
  openai: buildOpenAIProvider,
  openrouter: buildOpenRouterProvider,
  zai: buildZaiProvider,
};
