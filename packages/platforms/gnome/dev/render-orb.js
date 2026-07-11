// Headless render of the Cairo orb (drawOrb) to PNGs, for visual fidelity checks
// against assets/orb/manabars-orb.svg. Run: gjs -m dev/render-orb.js <outdir>
import Cairo from "cairo";
import { drawOrb, VIEW } from "../src/ext/orb-draw.js";

const outdir = ARGV[0] ?? ".";
const CASES = [
  { fill: 0.78, sev: "green", size: 200 },
  { fill: 0.58, sev: "blue", size: 200 },
  { fill: 0.78, sev: "green", size: 56 },
  { fill: 0.13, sev: "red", size: 56 },
];

for (const c of CASES) {
  const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, c.size, c.size);
  const cr = new Cairo.Context(surface);
  // Dark popup-like background so the white gloss/bubbles are judged in context.
  cr.setSourceRGBA(0.19, 0.19, 0.21, 1);
  cr.paint();
  const scale = c.size / VIEW;
  cr.scale(scale, scale);
  drawOrb(cr, { fill: c.fill, severity: c.sev, elapsed: 2.0, animating: true });
  const name = `${outdir}/orb-${c.sev}-${c.size}.png`;
  surface.writeToPNG(name);
  print(`wrote ${name}`);
}
