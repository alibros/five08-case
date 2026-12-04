# Five08 design language

The family look for every Five08 surface: the front page, each tool's landing page, and each tool's app. The tokens live in the panel designer's `src/tokens.css` (github.com/alibros/five08), the source of truth. Every other repo keeps a byte-for-byte copy with a header naming that source.

## The world

A hardware datasheet set on paper. It is a drawing sheet, not a product page: hairline rules instead of cards, figures in mono, one red used like a fault lamp. Dark mode is the same sheet under a bench lamp, warm charcoal with warm ink, never blue-black. Both themes follow the system unless the visitor pins one. The choice is shared across tools through `localStorage['five08:site-theme']` (`light`, `dark`, or absent for system), applied as `data-theme` on `<html>`.

## Colour roles

| Token | Role |
| --- | --- |
| `--paper`, `--paper-2…4` | Grounds, from page to recessed wells |
| `--rule`, `--rule-strong` | Hairlines and borders |
| `--ink`, `--ink-2…3`, `--muted`, `--faint` | Text from primary to legend |
| `--on-ink` | Text on ink fills |
| `--field` | Inputs |
| `--signal` (+ `-ink`, `-wash`, `-line`) | Faults, warnings, current selection, the measured figure. Never decoration. |
| `--pass` (+ `-wash`, `-line`) | Checks that pass, status OK |
| `--trace` | Guides and measurement overlays |

The strategy is restrained: neutrals from the materials, plus signal red. Apps may add scene and material colours (wood, acrylic, the 3D viewport) in their own CSS. They must not restate the tokens.

## Type

- **Archivo** (variable, with a width axis): all words. Headings are condensed (`font-stretch: var(--width-tight)`, 88%) at weight about 620. Body and UI text uses normal width.
- **IBM Plex Mono**: every number, unit, part number, coordinate, file format and legend. Use tabular figures with a slashed zero. A measurement never appears in the sans.
- **Chakra Petch 500**: the FIVE08 name only.
- Legends are mono, 9–10 px, uppercase, tracked about 0.13em, in `--faint`.

## Components

- **Primary action:** an ink fill with `--on-ink` text and a 2–3 px radius. On public pages it is uppercase condensed and turns signal on hover. In apps it is sentence case and goes to `--ink-2` on hover.
- **Chosen option** (segmented controls, chips, presets in a row): an ink fill with `--on-ink` text.
- **Selected object or card** (a material, a shape preset): a `--signal-wash` fill with a `--signal-line`/`--signal` border.
- **Active tab:** ink text with a 2 px ink bar, and its keycap filled with ink.
- **Quiet links:** mono, with an underline that draws in from the left in signal over a `--rule-strong` resting line.
- **Focus:** a 1.5 px signal outline at 3 px offset that lands from further out (from `tokens.css`).
- **Radius:** 3 px for app controls and 2 px for page buttons. Nothing rounder, except round things such as LEDs and callouts.
- **No:** side-stripe borders, glows used as decoration, gradient text, eyebrow labels above headings.

## The tool header (apps)

Every tool app opens with the same brand block at the left of its top bar:

- the FIVE08 wordmark (`five08-logo.svg`, 102 × 34 at 1x), linking to `/`, the family front page;
- three mono legend lines naming the tool, e.g. `EURORACK / CASE / DESIGNER`, with the tool word in ink.

After that come the tool's own read-outs and actions, with the primary export action at the far right.

## Public pages (front page, tool landings)

Public pages are set as a drawing sheet:

- a fixed sheet frame with zone marks (1–8 across, A–F down);
- a document masthead with a full-width ink rule;
- sections separated by hairline rules;
- a title block at the foot (name, title, drawn by, licence, rev, date, scale 1:1, units mm, sheet).

On the front page, each tool is a detail called out by a circled letter (A, B, …). The page opens on detail A's figure: the hero sets the FIVE08 name, a small dimensioned rail and the standfirst beside the first tool's live figure, which takes the larger share and sits in the first screen at laptop height. Detail A's block below it then carries only words. Every other block holds:

- a figure plate with a mono caption;
- a condensed heading;
- a standfirst;
- a two-column spec list (mono legend, then value);
- one primary action plus quiet links.

The figure on the plate is live. Each tool serves a bare 3D view of its example at `/<tool>/embed/` (transparent, no chrome beyond its own view controls, following the shared theme). The front page loads it into the plate when the plate nears the viewport, keeps the still image underneath, and swaps to the live view only when the embed posts `{ type: 'five08:embed-ready' }` to its parent on the same origin. Dragging turns the figure; the mouse wheel always scrolls the page. Each tool's CSP allows `frame-ancestors 'self'` for this, and nothing else may frame it.

## Motion

There are two durations (`--fast` 140 ms, `--slow` 400 ms) and one ease (`--ease`). Presses are linear and move 1 px down. Each page gets one authored moment; on the front page it is the 1 HP pitch being dimensioned. Reduced motion zeroes the durations, and every state still lands.

## Storage and service workers (shared origin)

- Local storage keys are prefixed with `five08-<tool>:`. The panel designer's older `five08:` and `five08.` keys stay as they are.
- A service worker lives under its tool's path (`/<tool>/sw.js`, scope `/<tool>/`) and names its caches `five08-<tool>-v<n>`.
