/** Display labels per provider. Shared by the adapters and the error fallback. */
export const PROVIDER_LABELS = {
  anthropic: "Claude",
  copilot: "Copilot",
  cursor: "Cursor",
  google: "Gemini",
  openai: "Codex",
  openrouter: "OpenRouter",
  zai: "z.ai",
} as const;

/** The display label for a provider, falling back to the raw name. */
export function providerLabel(provider: string): string {
  return (PROVIDER_LABELS as Record<string, string>)[provider] ?? provider;
}
