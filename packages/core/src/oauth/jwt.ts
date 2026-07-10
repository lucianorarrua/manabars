/**
 * Decode a JWT's `exp` claim to epoch milliseconds, or `null` if it can't be
 * read. Used as the expiry source when the credentials file carries no explicit
 * expiry field (parent spec: "decode JWT `exp`"). Signature is not verified —
 * these are our own tokens and we only read the expiry to decide when to refresh.
 */
export function decodeJwtExpMs(token: string | null): number | null {
  if (!token) return null;
  const segments = token.split(".");
  if (segments.length < 2) return null;

  const payload = decodeBase64UrlJson(segments[1]!);
  const exp = payload?.["exp"];
  return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  const decode = (globalThis as { atob?: (input: string) => string }).atob;
  if (typeof decode !== "function") return null;

  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "===".slice((base64.length + 3) % 4);

  try {
    const parsed = JSON.parse(decode(padded)) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
