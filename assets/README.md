# Shared brand assets

Cross-platform SVG assets consumed by every ManaBars platform. Kept at the repo
root (not under a single platform) because the orb and the provider logos are the
product's visual identity, shared by all delivery targets.

## `orb/manabars-orb.svg`

The mana orb — **visual source of truth** (see
`packages/platforms/gnome/design/orb-animation.md` for structure and animation).
Platforms do **not** load this at runtime; they reproduce it in their own toolkit
(GNOME redraws it with Cairo in `src/ext/orb-draw.js`). It is the reference the
reproductions must match.

## `logos/`

Per-provider marks shown in the popup provider header, keyed by provider id
(`anthropic-symbolic.svg`, `openai-symbolic.svg`). `default-symbolic.svg` is the
fallback for any provider without a dedicated mark (future providers). These **are**
loaded at runtime, so a platform build copies them into its bundle (the GNOME build
copies them into `dist-ext/logos/`).

Each logo is a monochrome `*-symbolic.svg` (paths use `currentColor`) so the host
recolors it to the popup foreground — the same neutral tone as the labels. Identity
comes from the logo shape + the provider name; only the status-colored *orb* carries
color, so nothing competes with it. The `-symbolic` suffix is what triggers the
recolor (a plain `.svg` renders raw/black in GNOME Shell).

`anthropic.svg` and `openai.svg` are the **official Claude/Codex marks**, recolored
to `currentColor`. `default.svg` is a generic geometric fallback (no brand). Mind
each brand's trademark and usage guidelines; keep the filenames and the
`currentColor` convention when updating.
