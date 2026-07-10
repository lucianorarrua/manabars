/**
 * Seed the core's disk cache with a fresh, synthetic snapshot per provider, so
 * the extension paints a real orb + popup with no credentials and no network —
 * handy for `preview.sh` and for eyeballing UI changes.
 *
 * The core serves a cached `ProviderUsage` verbatim while its `fetchedAt` is
 * within the poll interval (300s), so we stamp everything "now". The GJS cache
 * port keys files as `manabars:provider:<id>` → `manabars_provider_<id>.json`
 * under $XDG_CACHE_HOME/manabars (default ~/.cache/manabars).
 *
 * This only writes cache: the extension overwrites it on its next successful
 * live fetch, so seeded data is transient, not a config change.
 *
 *   node dev/seed-demo.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const now = new Date();
const iso = (msFromNow) => new Date(now.getTime() + msFromNow).toISOString();
const H = 3600_000;

const anthropic = {
  provider: "anthropic",
  label: "Claude",
  plan: "Max",
  items: [
    { id: "anthropic:session", kind: "session", label: "Sesión", model: null, scope: null,
      display: "percent", usedPct: 30, resetsAt: iso(3 * H), windowSeconds: 18000, status: "ok", pace: null },
    { id: "anthropic:weekly", kind: "weekly", label: "Semanal", model: null, scope: null,
      display: "percent", usedPct: 55, resetsAt: iso(4 * 24 * H), windowSeconds: 604800, status: "ok", pace: null },
  ],
  status: "ok",
  stale: false,
  fetchedAt: iso(0),
  error: null,
};

const openai = {
  provider: "openai",
  label: "Codex",
  plan: "Plus",
  items: [
    { id: "openai:session", kind: "session", label: "Sesión", model: null, scope: null,
      display: "percent", usedPct: 72, resetsAt: iso(2 * H), windowSeconds: 18000, status: "warn", pace: null },
    { id: "openai:credits", kind: "credits", label: "Créditos", model: null, scope: null,
      display: "amount", usedPct: null, used: 12.5, limit: 50, unit: "USD", resetsAt: null,
      windowSeconds: null, status: "ok", pace: null },
  ],
  status: "warn",
  stale: false,
  fetchedAt: iso(0),
  error: null,
};

const cacheDir = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "manabars");
mkdirSync(cacheDir, { recursive: true, mode: 0o700 });

for (const p of [anthropic, openai]) {
  const file = join(cacheDir, `manabars_provider_${p.provider}.json`);
  writeFileSync(file, JSON.stringify(p));
  console.log(`seeded ${file}`);
}
