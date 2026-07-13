# Mana orb — design and animation

`../../../../assets/orb/manabars-orb.svg` is the **visual source of truth for the orb** in the panel (ticket
#12). It is a liquid orb: a sphere that **drains** as you consume mana
(level = remaining session quota), with color by severity. This document
explains its structure and how to animate it, so it can be faithfully reproduced on any
platform (on GNOME it is redrawn with Cairo in a `St.DrawingArea`; see
`src/ext/orb.js`).

> The SVG uses `viewBox="0 0 200 200"`, center `(100,100)`, radius `r = 80`.

## Input parameters (CSS custom properties)

The complete look is controlled through variables — there are no discrete assets to
swap:

| Variable       | Role                                            |
| -------------- | ----------------------------------------------- |
| `--mana-fill`  | Liquid level, **0..1** (remaining fraction)     |
| `--mana-top`   | Wave crest / top highlight band                 |
| `--mana-mid`   | Liquid body (front wave)                         |
| `--mana-bot`   | Liquid bottom (back wave) and ring               |
| `--mana-glow`  | Outer halo color                                |
| `--orb-bg`     | Background of the empty part of the orb         |

### Presets by severity

| Severity     | `--mana-top` | `--mana-mid` | `--mana-bot` | `--mana-glow`         | `--orb-bg` |
| ------------ | ------------ | ------------ | ------------ | --------------------- | ---------- |
| green (ok)   | `#8bf0b8`    | `#2fbf6b`    | `#0f7a41`    | `rgba(52,209,125,.7)` | `#0d2016`  |
| amber (warn) | `#ffd27a`    | `#ff9f0a`    | `#a85f00`    | `rgba(255,176,32,.6)` | `#241706`  |
| red (exh.)   | `#ff8a95`    | `#ff3b4e`    | `#a0121f`    | `rgba(255,90,106,.6)` | `#240a0d`  |
| blue (neutral)| `#7db1ff`   | `#2f6bff`    | `#173fb0`    | `rgba(74,138,255,.75)`| `#0f1836`  |

Blue is the neutral/brand accent; severity (green/amber/red) is what the
widget uses (it maps `Status` ok/warn/exhausted).

## Layers (back to front)

1. **Halo** (`.mb-glow`): circle `r=86` with blur (`feGaussianBlur stdDeviation=7`),
   color `--mana-glow`.
2. **Empty**: circle `r=80` with `--orb-bg`.
3. **Liquid** (clipped to `circle r=80`): a `.mb-liquid` group displaced
   vertically according to the level, with three waves and bubbles:
   - `translateY(calc(80px - var(--mana-fill) * 160px))` — with `--mana-fill=1`
     the liquid reaches the top; with `0`, the bottom. The surface of the waves is
     at `y=100` within the group, so in orb space it ends up at
     `y = 180 − fill·160`.
   - **back wave** (`--mana-bot`, opacity .55), **front wave** (`--mana-mid`),
     **top band** (`--mana-top`, opacity .45), all sinusoidal paths.
   - **5 white bubbles** rising up.
4. **Rings**: `stroke rgba(255,255,255,.35)` (1.5px) + `stroke --mana-bot`
   (1px, opacity .4).
5. **Highlights**: top-left ellipse `rgba(255,255,255,.55)` rotated −25°, and
   a faint bottom reflection `rgba(255,255,255,.16)`.

## Animation

Four movements, all suspended with `@media (prefers-reduced-motion:reduce)`:

| Class                              | Keyframe    | Effect                                         | Period |
| ---------------------------------- | ----------- | ---------------------------------------------- | ------- |
| `.mb-glow`                         | `mb-pulse`  | opacity .45↔.8, scale 1↔1.07 (the halo breathes) | 3.6s    |
| `.mb-wave-back`                    | `mb-surf`   | `translateY 0↔3.5px`                            | 5s      |
| `.mb-wave-front`, `.mb-wave-top`   | `mb-surf2`  | `translateY 1.5px↔-2.5px`                       | 3.8s    |
| `.mb-b1..b5`                       | `mb-bubble` | rise `translateY 0→-92px`, scale .6→1, fade    | 3.6–5.2s (with delays 0/.7/1.5/2.2/3s) |

`mb-bubble`: `0%` `translateY(0) scale(.6) opacity 0` → `15%` opacity .85 →
`80%` opacity .55 → `100%` `translateY(-92px) scale(1) opacity 0`.

### How it is reproduced on GNOME (Cairo + Clutter)

`src/ext/orb.js` does not embed the SVG (librsvg neither animates nor resolves the CSS vars):
it **redraws** it in a `St.DrawingArea`, scaling the 200×200 space, and animates with
a `Clutter.Timeline` (`repeat_count = -1`) that on each `new-frame` advances a
time phase and calls `queue_repaint()`:

- The **level** is computed the same as the SVG: surface at `y = 180 − fill·160`.
- The **waves** are drawn as filled sinusoids (back with `--mana-bot`,
  front with `--mana-mid`, band with `--mana-top`) with a vertical bob and a
  horizontal offset that travels with the phase.
- The **bubbles** interpolate their `progress` from the phase + their delay.
- The **halo** modulates opacity/scale; the **highlight** and the **rings** are fixed.
- The timeline only runs while the actor is `mapped`, and is disabled when
  `St.Settings.get().enable_animations` is `false` (equivalent to
  `prefers-reduced-motion`), leaving a static frame. This way the idle footprint
  is zero (spec #8, story 29).
