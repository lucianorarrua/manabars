/**
 * Pure Cairo drawing of the mana orb, reproducing assets/orb/manabars-orb.svg (see
 * design/orb-animation.md). Kept free of St/Clutter so it can be exercised with a
 * plain Cairo surface (the orb's only headless-verifiable seam) and imported by
 * `orb.js`, which owns the St actor + the animation timeline.
 *
 * `drawOrb(cr, { fill, severity, elapsed, animating })` paints one frame into the
 * current context; the caller sets the scale/translation so the 200×200 design
 * space maps to the widget.
 */

import Cairo from "cairo";

const TAU = 2 * Math.PI;

// The SVG's design space; all geometry below is authored in these units.
export const VIEW = 200;
const CX = 100;
const CY = 100;
const R = 80;

/**
 * Severity palette, straight from the SVG presets (design/orb-animation.md).
 * `top`/`mid`/`bot` are the wave crest/body/floor; `glow` the halo; `bg` the
 * empty (drained) fill. Each is [r,g,b] (0–1); glow carries its own alpha.
 */
export const PALETTE = {
  green: {
    top: [0.545, 0.941, 0.722],
    mid: [0.184, 0.749, 0.42],
    bot: [0.059, 0.478, 0.255],
    glow: [0.204, 0.82, 0.49, 0.7],
    bg: [0.051, 0.125, 0.086],
  },
  orange: {
    top: [1.0, 0.824, 0.478],
    mid: [1.0, 0.624, 0.039],
    bot: [0.659, 0.373, 0.0],
    glow: [1.0, 0.69, 0.125, 0.6],
    bg: [0.141, 0.09, 0.024],
  },
  red: {
    top: [1.0, 0.541, 0.584],
    mid: [1.0, 0.231, 0.306],
    bot: [0.627, 0.071, 0.122],
    glow: [1.0, 0.353, 0.416, 0.6],
    bg: [0.141, 0.039, 0.051],
  },
};

// The five bubbles: base x, radius, per-bubble white opacity, rise period (s)
// and start delay (s), mirroring .mb-b1..b5 (and their fill alphas) in the SVG.
const BUBBLES = [
  { x: 80, r: 3.6, op: 0.7, period: 3.6, delay: 0.0 },
  { x: 118, r: 2.6, op: 0.6, period: 4.6, delay: 0.7 },
  { x: 96, r: 3.0, op: 0.62, period: 4.1, delay: 1.5 },
  { x: 128, r: 2.2, op: 0.5, period: 5.2, delay: 2.2 },
  { x: 66, r: 2.4, op: 0.55, period: 4.4, delay: 3.0 },
];

/** Paint one orb frame. `fill` is 0–1 remaining, `elapsed` seconds. */
export function drawOrb(cr, { fill, severity, elapsed, animating }) {
  const p = PALETTE[severity] ?? PALETTE.green;
  const clampedFill = Math.max(0, Math.min(1, fill));
  const t = elapsed ?? 0;

  drawGlow(cr, p, t, animating);
  drawEmpty(cr, p);
  drawLiquid(cr, p, clampedFill, t, animating);
  drawRings(cr, p);
  drawGloss(cr);
}

function drawGlow(cr, p, t, animating) {
  // .mb-glow breathes: opacity .45↔.8, scale 1↔1.07 (3.6s). The opaque empty
  // circle is painted on top, so this reads as a soft aura around the rim.
  const pulse = animating ? 0.5 + 0.5 * Math.sin((TAU * t) / 3.6) : 0.5;
  const alpha = p.glow[3] * (0.7 + 0.3 * pulse);
  const radius = R * (1.16 + 0.07 * pulse);
  const g = new Cairo.RadialGradient(CX, CY, R * 0.7, CX, CY, radius);
  g.addColorStopRGBA(0, p.glow[0], p.glow[1], p.glow[2], alpha);
  g.addColorStopRGBA(0.62, p.glow[0], p.glow[1], p.glow[2], alpha * 0.85);
  g.addColorStopRGBA(1, p.glow[0], p.glow[1], p.glow[2], 0);
  cr.setSource(g);
  cr.arc(CX, CY, radius, 0, TAU);
  cr.fill();
}

function drawEmpty(cr, p) {
  cr.setSourceRGBA(p.bg[0], p.bg[1], p.bg[2], 1);
  cr.arc(CX, CY, R, 0, TAU);
  cr.fill();
}

function drawLiquid(cr, p, fill, t, animating) {
  cr.save();
  cr.arc(CX, CY, R, 0, TAU);
  cr.clip();

  // Surface height mirrors the SVG: y = 180 − fill·160 (fill 0..1).
  const surface = 180 - fill * 160;
  const backBob = animating ? 1.75 + 1.75 * Math.sin((TAU * t) / 5) : 1.75;
  const frontBob = animating ? -0.5 + 2.0 * Math.sin((TAU * t) / 3.8) : 0;
  const travel = animating ? t : 0;

  fillWave(cr, surface + backBob, 5, 0.05, travel * 0.6, p.bot, 0.55);
  fillWave(cr, surface + frontBob, 6, 0.06, travel * -0.9 + 1, p.mid, 1.0);
  fillBand(cr, surface + frontBob, 6, 0.06, travel * -0.9 + 1, p.top, 0.45);

  if (fill > 0.02) drawBubbles(cr, surface, t, animating);

  cr.restore();
}

/** A filled sine surface from `baseY` down to the orb's bottom. */
function fillWave(cr, baseY, amp, freq, phase, color, alpha) {
  cr.setSourceRGBA(color[0], color[1], color[2], alpha);
  cr.moveTo(CX - R - 10, VIEW + 10);
  for (let x = CX - R - 10; x <= CX + R + 10; x += 4) {
    cr.lineTo(x, baseY + amp * Math.sin(freq * x + phase));
  }
  cr.lineTo(CX + R + 10, VIEW + 10);
  cr.closePath();
  cr.fill();
}

/** A thin crest band riding just above the wave surface. */
function fillBand(cr, baseY, amp, freq, phase, color, alpha) {
  cr.setSourceRGBA(color[0], color[1], color[2], alpha);
  cr.moveTo(CX - R - 10, baseY + 8);
  for (let x = CX - R - 10; x <= CX + R + 10; x += 4) {
    cr.lineTo(x, baseY + amp * Math.sin(freq * x + phase));
  }
  cr.lineTo(CX + R + 10, baseY + 8);
  cr.closePath();
  cr.fill();
}

function drawBubbles(cr, surface, t, animating) {
  for (const b of BUBBLES) {
    const progress = animating ? frac((t + b.delay) / b.period) : 0.5;
    const y = 180 - progress * 92; // rise from the bottom by 92, like .mb-bubble
    if (y < surface) continue; // stay within the liquid
    const alpha = bubbleAlpha(progress);
    if (alpha <= 0) continue;
    const scale = 0.6 + 0.4 * progress;
    // Effective opacity = the mb-bubble rise/fade envelope × the bubble's own
    // fill alpha, matching the SVG (fixed fill alpha animated by opacity keyframes).
    cr.setSourceRGBA(1, 1, 1, alpha * b.op);
    cr.arc(b.x, y, b.r * scale, 0, TAU);
    cr.fill();
  }
}

function drawRings(cr, p) {
  cr.setLineWidth(1.5);
  cr.setSourceRGBA(1, 1, 1, 0.35);
  cr.arc(CX, CY, R - 1, 0, TAU);
  cr.stroke();
  cr.setLineWidth(1);
  cr.setSourceRGBA(p.bot[0], p.bot[1], p.bot[2], 0.4);
  cr.arc(CX, CY, R - 1, 0, TAU);
  cr.stroke();
}

function drawGloss(cr) {
  // Top-left gloss: ellipse rx27 ry16 rotated −25° at (72,60). The save/restore
  // only isolates the CTM used to build the ellipse path — the white source is
  // set *after* restore (restore reverts the source too, so setting it before
  // would leave the fill using the previous, dark ring color; see SVG fidelity).
  cr.save();
  cr.translate(72, 60);
  cr.rotate((-25 * Math.PI) / 180);
  cr.scale(27, 16);
  cr.arc(0, 0, 1, 0, TAU);
  cr.restore();
  cr.setSourceRGBA(1, 1, 1, 0.55);
  cr.fill();
  // Faint lower reflection.
  cr.save();
  cr.translate(128, 142);
  cr.scale(11, 5);
  cr.arc(0, 0, 1, 0, TAU);
  cr.restore();
  cr.setSourceRGBA(1, 1, 1, 0.16);
  cr.fill();
}

function frac(n) {
  return n - Math.floor(n);
}

/** .mb-bubble opacity envelope: 0 → .85 (15%) → .55 (80%) → 0 (100%). */
function bubbleAlpha(progress) {
  if (progress < 0.15) return (progress / 0.15) * 0.85;
  if (progress < 0.8) return 0.85 - ((progress - 0.15) / 0.65) * 0.3;
  return 0.55 * (1 - (progress - 0.8) / 0.2);
}
