/**
 * The top-bar mana orb, drawn with Cairo (continuous fill — no discrete assets).
 * The orb *drains*: the liquid level is the principal provider's remaining
 * session quota; its color/stroke are the provider's worst severity. Reproduces
 * the mockup's sphere gradient + top-left highlight (design/mockup.html §1d/4c).
 */

import GObject from "gi://GObject";
import St from "gi://St";
import Cairo from "cairo";

/** [r,g,b] triples (0–1) per severity: dark base, mid, bright top of the liquid. */
const COLORS = {
  green: { dark: [0.03, 0.24, 0.16], base: [0.18, 0.76, 0.49], bright: [0.34, 0.89, 0.54] },
  orange: { dark: [0.29, 0.16, 0.02], base: [0.9, 0.51, 0.04], bright: [1.0, 0.64, 0.28] },
  red: { dark: [0.29, 0.09, 0.08], base: [0.85, 0.28, 0.24], bright: [0.96, 0.38, 0.32] },
};

export const ManaOrb = GObject.registerClass(
  class ManaOrb extends St.DrawingArea {
    _init(size) {
      super._init({
        style_class: "manabars-orb",
        width: size,
        height: size,
        y_align: 2 /* Clutter.ActorAlign.CENTER */,
      });
      this._fillPct = 0;
      this._severity = "green";
      this.connect("repaint", this._onRepaint.bind(this));
    }

    /** Set the remaining fill (0–100) and severity color, then repaint. */
    setState(fillPct, severity) {
      this._fillPct = Math.max(0, Math.min(100, Number.isFinite(fillPct) ? fillPct : 0));
      this._severity = COLORS[severity] ? severity : "green";
      this.queue_repaint();
    }

    _onRepaint(area) {
      const cr = area.get_context();
      const [w, h] = area.get_surface_size();
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.min(w, h) / 2 - 1.5;
      const c = COLORS[this._severity];

      // Sphere body, clipped to the circle.
      cr.save();
      cr.arc(cx, cy, r, 0, 2 * Math.PI);
      cr.clip();

      // Dim tinted background = the empty (drained) part of the orb.
      cr.setSourceRGBA(c.dark[0], c.dark[1], c.dark[2], 0.55);
      cr.paint();

      // The liquid fills from the bottom up to the remaining level.
      const top = cy + r - 2 * r * (this._fillPct / 100);
      const liquid = new Cairo.LinearGradient(0, cy - r, 0, cy + r);
      liquid.addColorStopRGBA(0, c.bright[0], c.bright[1], c.bright[2], 0.95);
      liquid.addColorStopRGBA(1, c.base[0], c.base[1], c.base[2], 1.0);
      cr.setSource(liquid);
      cr.rectangle(cx - r, top, 2 * r, cy + r - top);
      cr.fill();

      // Glossy top-left highlight.
      const gloss = new Cairo.RadialGradient(
        cx - r * 0.35,
        cy - r * 0.4,
        r * 0.05,
        cx - r * 0.3,
        cy - r * 0.35,
        r * 0.95,
      );
      gloss.addColorStopRGBA(0, 1, 1, 1, 0.5);
      gloss.addColorStopRGBA(1, 1, 1, 1, 0);
      cr.setSource(gloss);
      cr.arc(cx, cy, r, 0, 2 * Math.PI);
      cr.fill();
      cr.restore();

      // Severity stroke ring.
      cr.setLineWidth(1.5);
      cr.setSourceRGBA(c.base[0], c.base[1], c.base[2], 0.95);
      cr.arc(cx, cy, r, 0, 2 * Math.PI);
      cr.stroke();

      if (cr.$dispose) cr.$dispose();
    }
  },
);
