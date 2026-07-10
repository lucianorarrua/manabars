import type { FileSystem } from "../ports.js";

/**
 * Atomically replace a file: write a temp sibling, then rename it over the
 * target. The rename is the atomic step, so a reader (e.g. the official CLI)
 * never observes a half-written credentials file. See ADR 0002.
 */
export async function atomicWriteFile(
  fs: FileSystem,
  path: string,
  contents: string,
): Promise<void> {
  const tempPath = `${path}.tmp`;
  await fs.writeFile(tempPath, contents);
  await fs.rename(tempPath, path);
}

/**
 * Is a token expired (or about to be)? A skew treats a token expiring within the
 * next few seconds as already stale, so we refresh proactively rather than race
 * a fetch. Unknown expiry (`null`) → not expired: we cannot justify a refresh.
 */
export function isExpired(expiresAtMs: number | null, now: Date, skewSeconds = 30): boolean {
  if (expiresAtMs == null) return false;
  return expiresAtMs - skewSeconds * 1000 <= now.getTime();
}
