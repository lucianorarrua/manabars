import type { ProviderUsage } from "../../contract.js";
import { rollUpStatus } from "../../status.js";
import { PROVIDER_LABELS } from "../labels.js";
import type { ProviderContext } from "../types.js";
import {
  CURSOR_COOKIE_DOMAIN,
  CURSOR_COOKIE_NAME,
  fetchCursorUsage,
} from "./client.js";
import { deriveCursorPlan, parseCursorUsage } from "./parser.js";

/**
 * Build the `cursor` provider: authenticate with the cursor.com browser session
 * cookie (read via the optional `cookies` port), fetch plan usage, and normalize
 * it into included-requests / usage-dollars items with the billing-cycle reset.
 *
 * Cursor has no key-based usage API, so without a cookie source — or without a
 * live session — this degrades to a per-provider `error` with an actionable
 * "log in to cursor.com" message rather than crashing the snapshot (the core
 * turns a throwing builder into `status: "error"`).
 */
export async function buildCursorProvider(ctx: ProviderContext): Promise<ProviderUsage> {
  const now = ctx.ports.clock.now();

  const jar = ctx.ports.cookies;
  if (!jar) {
    throw new Error(
      "cursor: no browser cookie source on this platform — log in to cursor.com in your browser",
    );
  }

  const token = await jar.getCookie(CURSOR_COOKIE_DOMAIN, CURSOR_COOKIE_NAME);
  if (!token) {
    throw new Error(
      "cursor: no cursor.com session — log in to cursor.com in your browser",
    );
  }

  const raw = await fetchCursorUsage(ctx.ports.http, token);
  const items = parseCursorUsage(raw, ctx.thresholds, now);

  return {
    provider: "cursor",
    label: PROVIDER_LABELS.cursor,
    plan: deriveCursorPlan(raw.membership.membershipType),
    items,
    status: rollUpStatus(items),
    stale: false,
    fetchedAt: now.toISOString(),
    error: null,
  };
}
