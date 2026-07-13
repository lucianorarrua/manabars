# AGENTS.md

Guidance for AI agents working in this repository.

## Language convention

- **Conversation / working sessions: Spanish.** Talk to the user in Spanish.
- **Everything generated: English.** Code, identifiers, comments, commit messages,
  ADRs, `CONTEXT.md`, docs, and any other committed artifact are written in English.

This split keeps the codebase and its documentation in a single, universal language
while the day-to-day collaboration happens in the user's preferred language.

## Keep `docs/ARCHITECTURE.md` in sync

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) is the contributor-facing map of the
project: components, how they relate, and the reasoning behind the structure.
**Whenever you add or modify an ADR in `docs/adr/`, or make any architectural
decision or structural change (new package, moved responsibility, changed contract
or seam), update `docs/ARCHITECTURE.md` in the same change** — diagrams, tables, and
ADR links included. It must never lag behind the ADRs or the actual code structure.

## UI fidelity — match the mockups

Each platform ships a `design/mockup.html` under
`packages/platforms/<platform>/design/`. **It is the visual source of truth.** Every
UI must reproduce it as faithfully as possible — layout, hierarchy, colors, spacing,
corner radii, typography, bar states, and the exact label texts (e.g. "Reinicia en 3h
12m", "ventana 5h", "Plan Pro"). Do **not** reuse the mockup HTML as code (it is a
self-contained reference with technical debt, per `proposal.md` §10) — rebuild the UI
natively in the platform's toolkit, matching the design.

Each mockup is an **annotated reference sheet**: it shows several states and variants
inline (panel-label compactness options, dark/light Adwaita popup, bar severities,
collapsed/expanded sections) with numbered notes. Implement the states it documents.

**You cannot judge fidelity from the HTML source** — the mockup base64-packs its
assets and unpacks them with JavaScript at load. Always render it to an image and look
at it with your own (multimodal) eyes.

### Render a mockup to an image

The page unpacks asynchronously, so use a JS-executing headless browser with a time
budget (a static HTML parse shows nothing):

```bash
google-chrome-stable --headless=new --disable-gpu --hide-scrollbars \
  --virtual-time-budget=6000 --window-size=560,2600 \
  --screenshot=/tmp/mockup.png \
  "file://$PWD/packages/platforms/<platform>/design/mockup.html"
```

Then open `/tmp/mockup.png` with the Read tool to see the design. The sheet is tall;
if content is cut off, increase the `--window-size` height and re-render. Keep these
renders in a scratch/temp dir — do not commit large PNGs.

### Workflow for implementing or changing a UI

1. Render the platform's mockup and study it. Extract the concrete design tokens
   (hex colors, px spacing, radii, font sizes/weights, bar fill colors per severity)
   and the exact strings.
2. Build the UI natively to match.
3. Render **your** running UI to an image and compare it side by side with the mockup
   render. Iterate until they match. Treat a visible divergence as a bug.

