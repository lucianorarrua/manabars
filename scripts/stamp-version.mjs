#!/usr/bin/env node
/**
 * Stamp a release version into the artifacts that carry one.
 *
 * The git tag is the single source of truth (`v0.2.1`); nothing in the tree is
 * hand-edited per release. Two consumers need the version in different shapes:
 *
 *  - **GNOME** — `metadata.json` needs an *integer* `version` that only ever grows
 *    (extensions.gnome.org rejects a non-integer, and the shell compares it to
 *    decide whether an update is newer). We derive it as
 *    `major * 10000 + minor * 100 + patch`, so 0.2.1 → 201 and 1.0.0 → 10000. The
 *    human-readable string goes in `version-name` (GNOME 45+).
 *  - **Windows** — MSBuild wants a 4-part numeric `AssemblyVersion`; we print
 *    `X.Y.Z.0` and the workflow passes it to `dotnet publish`.
 *
 * Usage:
 *   node scripts/stamp-version.mjs 0.2.1          # stamp + report
 *   node scripts/stamp-version.mjs v0.2.1 --dry-run
 *
 * On GitHub Actions it also appends the derived values to `$GITHUB_OUTPUT`.
 */

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GNOME_METADATA = join(REPO_ROOT, "packages/platforms/gnome/static/metadata.json");

/** `v0.2.1` / `0.2.1` / `0.2.1-rc.1` → the parts we need. Anything else is fatal. */
function parseVersion(raw) {
  const cleaned = String(raw ?? "").trim().replace(/^v/, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) {
    throw new Error(
      `Not a semver version: "${raw}". Expected X.Y.Z (optionally -prerelease), e.g. 0.2.1`,
    );
  }
  const [, major, minor, patch, prerelease] = match.map((part, i) =>
    i === 0 || i === 4 ? part : Number(part),
  );
  if (minor > 99 || patch > 99) {
    // The packed integer would stop being monotonic; bump the next component up.
    throw new Error(
      `minor and patch must stay below 100 for the GNOME integer version (got ${cleaned})`,
    );
  }
  return {
    semver: cleaned,
    gnomeVersion: major * 10000 + minor * 100 + patch,
    assemblyVersion: `${major}.${minor}.${patch}.0`,
    prerelease: prerelease ?? null,
  };
}

function stampGnomeMetadata({ semver, gnomeVersion }, dryRun) {
  const source = readFileSync(GNOME_METADATA, "utf8");
  const metadata = JSON.parse(source);
  metadata.version = gnomeVersion;
  metadata["version-name"] = semver;
  if (!dryRun) {
    // Keep the file's 2-space shape and trailing newline so the diff stays readable.
    writeFileSync(GNOME_METADATA, `${JSON.stringify(metadata, null, 2)}\n`);
  }
  return metadata;
}

const [rawVersion, ...flags] = process.argv.slice(2);
const dryRun = flags.includes("--dry-run");

let version;
try {
  version = parseVersion(rawVersion);
} catch (error) {
  console.error(`stamp-version: ${error.message}`);
  process.exit(1);
}

const metadata = stampGnomeMetadata(version, dryRun);

console.log(`version         ${version.semver}${version.prerelease ? " (prerelease)" : ""}`);
console.log(`gnome version   ${metadata.version} (version-name: ${metadata["version-name"]})`);
console.log(`assembly        ${version.assemblyVersion}`);
if (dryRun) console.log("(dry run — nothing written)");

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `semver=${version.semver}`,
      `gnome_version=${version.gnomeVersion}`,
      `assembly_version=${version.assemblyVersion}`,
      `prerelease=${version.prerelease ? "true" : "false"}`,
      "",
    ].join("\n"),
  );
}
