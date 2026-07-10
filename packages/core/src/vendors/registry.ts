import { buildAnthropicProvider } from "./anthropic/index.js";
import type { ProviderBuilder } from "./types.js";

/**
 * Per-provider adapters, keyed by provider name. All provider-specific
 * request/response knowledge is isolated here (and under each `vendors/<name>/`),
 * so an endpoint change is localized. The skeleton ships only `anthropic`.
 */
export const PROVIDER_BUILDERS: Record<string, ProviderBuilder> = {
  anthropic: buildAnthropicProvider,
};
