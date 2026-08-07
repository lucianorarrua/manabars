# ADR 0008 — Release artifacts built from a tag, one per platform

- Status: Accepted
- Date: 2026-08-06
- Relates to: ADR 0004 (platform delivery)

## Context

Installing ManaBars meant cloning the repo, installing pnpm, building the core,
then building the platform: three tools and a documented ordering (the app's
`.csproj` only bundles the sidecar if the sidecar was compiled first). That is a
reasonable contributor workflow and an unreasonable **user** workflow — nobody
installs a desktop widget by setting up a TypeScript monorepo.

The build steps themselves are already scripted and already work. What was missing
was a machine that runs them on a clean checkout and puts the results somewhere
downloadable, plus a decision about what "the results" are for each platform.

Two constraints shape the answer:

- The Windows app is **WPF**, so it must be built on Windows. The GNOME bundle needs
  `glib-compile-schemas`, so it is built on Linux. There is no single build host.
- ADR 0004's split means the shipped unit differs per platform: GNOME consumes the
  shared logic **in-process** (esbuild bundles core + presenter into `extension.js`),
  while Windows consumes it through the **sidecar executable**, which has to travel
  inside the app's bundle.

## Decision

**The git tag is the only declared version.** `scripts/stamp-version.mjs` derives
every other shape from `vX.Y.Z`: the integer `version` plus `version-name` that
GNOME's `metadata.json` requires, and the 4-part `AssemblyVersion` MSBuild wants.
No file in the tree is hand-edited per release, so a version can never be half-bumped.

**One artifact per way a user actually installs**, built by
`.github/workflows/release.yml` on the platform that can build it:

| Platform | Artifact | Why this shape |
|---|---|---|
| GNOME 50 | `manabars@lucianorarrua.github.io.shell-extension.zip` | `dist-ext/` already **is** the installable layout (metadata at root, compiled schema); zipping it is what `gnome-extensions install` consumes. |
| Windows x64 | `ManaBars-<v>-win-x64.zip` | Self-contained + single-file: no .NET runtime to install, nothing to uninstall. For people who will not run an unsigned installer. |
| Windows x64 | `ManaBars-Setup-<v>.exe` | Inno Setup, **per-user** (`%LOCALAPPDATA%\Programs`), so it raises no UAC prompt and needs no admin. Start-menu entry and a real uninstaller. |
| all | `SHA256SUMS.txt` | The binaries are unsigned; a checksum is the only integrity signal we can offer. |

macOS ships nothing until #24/#30-#32 land.

**Publishing is not code-signed.** A Windows Authenticode certificate is a recurring
cost this project does not carry, so SmartScreen will warn on first run and the
release notes say so plainly rather than letting users discover it.

**The GitHub release zip is the GNOME channel for now**, not
extensions.gnome.org. EGO is the distribution GNOME users expect (browser install,
automatic updates) but it adds a review round-trip, and `metadata.json` currently
declares `shell-version: ["50"]` only — a narrow audience for a review queue. The
zip is available immediately and EGO remains open later; the artifact is already in
the exact format EGO accepts.

**CI gates the tag.** `.github/workflows/ci.yml` runs the typecheck, the Vitest
suites, the xUnit client tests and a GNOME build on every push and PR, so a release
tag is never the first time a build is attempted. It does not verify the native UIs
— those are checked by eye against `design/mockup.html` (AGENTS.md), which no runner
can do.

## Consequences

- Users install from a release page; the README's build instructions become the
  contributor path, not the only path.
- Cutting a release is `git tag v0.2.1 && git push --tags`. Nothing else.
- `workflow_dispatch` builds all artifacts without publishing, so the pipeline can
  be exercised without burning a version number.
- The Windows download is large (~100 MB sidecar from `bun --compile`'s embedded
  runtime, plus the self-contained .NET app). Accepted for now: it is the price of
  "nothing else to install", and it is the same binary ADR 0004 already chose.
- Adding a platform means adding a job, not redesigning the pipeline.
