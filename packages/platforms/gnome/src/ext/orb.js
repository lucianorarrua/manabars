/**
 * The top-bar mana orb: an `St.DrawingArea` that paints the liquid sphere via the
 * pure `drawOrb` (see orb-draw.js / design/orb-animation.md) and animates it with
 * a Clutter timeline. The orb *drains* — level and color both come from the
 * tracked window (`orb-window`, default session): the panel chip reads the
 * principal provider, and the popup reuses this same actor per provider header.
 *
 * The timeline runs only while the actor is mapped and is skipped when animations
 * are disabled (reduced motion), so the resident cost at rest is zero (spec #8).
 */

import GObject from "gi://GObject";
import St from "gi://St";
import Clutter from "gi://Clutter";

import { PALETTE, VIEW, drawOrb } from "./orb-draw.js";

export const ManaOrb = GObject.registerClass(
  class ManaOrb extends St.DrawingArea {
    _init(size) {
      super._init({
        style_class: "manabars-orb",
        width: size,
        height: size,
        y_align: Clutter.ActorAlign.CENTER,
      });
      this._fill = 0; // 0–1 remaining fraction
      this._severity = "green";
      this._elapsed = 0; // seconds, drives every animation
      this._timeline = null;

      this.connect("repaint", this._onRepaint.bind(this));
      this.connect("notify::mapped", this._syncAnimation.bind(this));
      this.connect("destroy", this._stopTimeline.bind(this));
    }

    /** Set the remaining fill (0–100) and severity color, then repaint. */
    setState(fillPct, severity) {
      const pct = Number.isFinite(fillPct) ? Math.max(0, Math.min(100, fillPct)) : 0;
      this._fill = pct / 100;
      this._severity = PALETTE[severity] ? severity : "green";
      this.queue_repaint();
    }

    _syncAnimation() {
      const animate = this.mapped && St.Settings.get().enable_animations;
      if (animate) this._startTimeline();
      else this._stopTimeline();
    }

    _startTimeline() {
      if (this._timeline) return;
      // A long loop so the sub-periods (3.6s, 5s, …) barely ever see the wrap.
      this._timeline = new Clutter.Timeline({ actor: this, duration: 60000, repeat_count: -1 });
      this._timeline.connect("new-frame", () => {
        this._elapsed = this._timeline.get_elapsed_time() / 1000;
        this.queue_repaint();
      });
      this._timeline.start();
    }

    _stopTimeline() {
      if (!this._timeline) return;
      this._timeline.stop();
      this._timeline.run_dispose();
      this._timeline = null;
      this._elapsed = 0;
      this.queue_repaint();
    }

    _onRepaint(area) {
      const cr = area.get_context();
      const [w, h] = area.get_surface_size();
      const scale = Math.min(w, h) / VIEW;
      cr.scale(scale, scale);
      cr.translate((w / scale - VIEW) / 2, (h / scale - VIEW) / 2);

      drawOrb(cr, {
        fill: this._fill,
        severity: this._severity,
        elapsed: this._elapsed,
        animating: this._timeline != null,
      });

      if (cr.$dispose) cr.$dispose();
    }
  },
);
