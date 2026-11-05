# Engraving on panels (laser)

Agreed in conversation on 2026-11-05. Printed builds come later.

## Purpose

Let people engrave anything on any panel of a laser-cut case: a name or logo, connector labels on the back, art or photos, reference text. Each item is filled (burnt into the surface), scored (a thin traced line) or cut right through, on the panel's outside or inside face.

## Stored design (`cfg.engrave`)

- `items[]`: `{ id, panel, face: 'outside' | 'inside', mode: 'fill' | 'score' | 'cut', x, y, rotation, kind }`.
  - `panel` is the colour-paint key of a panel (`case:side-left`, `case:side-right`, `case:Back`, …).
  - `x, y` are millimetres from the panel's centre in the panel's own frame (seen from the outside), so items follow the panel when HP or rows change.
  - Text: `text` (multi-line), `font`, `size` (cap height in mm), `align`, `letterSpacing`, `lineHeight`.
  - Image: `asset` (id into `cfg.engrave.assets`), `width` (mm), `invert`, `trace` (threshold 0–1, or null to keep a photo as greyscale).
- `assets`: `{ id: { name, type: 'svg' | 'raster', data } }`. Photos are scaled down (longest side 1200 px) and made greyscale on import. Share links drop raster assets and say so.
- Old designs load with no engravings.

## Engrave tab (key 5, laser builds only)

Panel picker and Outside/Inside switch; a canvas with the panel's real outline and shaded keep-out areas (rail screws, tabs, joints, cut-outs, edge margin); drag to move, corner handles to resize, a rotate handle, centre buttons. Item list: add text, add image (SVG/PNG/JPG), duplicate, delete, copy to the other side panel mirrored. Settings for the selected item. About eight open-licence fonts (sans, slab, serif, mono, condensed, stencil, techno, script) loaded on demand, plus Hershey single-line fonts for score mode.

## Geometry

- Text becomes outlines via opentype.js (single-line fonts become polylines). SVG logos become outlines. Photos stay greyscale images (fill only) unless traced at a threshold into outlines.
- Items are placed onto each panel's flat shape; split panels share the design between pieces (clipped), so a name across a seam lines up.
- Cut-through items are subtracted from the panel before splitting: real holes in 3D, ordinary cut lines.
- Warnings (with fixes where possible): cut within 2 × sheet thickness of an edge, joint, tab, slot or rail screw; islands that would fall out (fix: stencil font, or engrave the islands instead); features thinner than about 3 × kerf.

## Sheets and files

- The engraved face goes up. Inside-only panels are laid mirrored. Left and right side panels with different designs become two parts.
- Both faces: the panel is cut outside-up with the outside design; extra flip sheets carry a jig (the panels' mirrored outlines, 0.2 mm loose, cut from scrap) and the inside designs over it.
- SVG colours: photos (embedded greyscale) first, blue fill, green score, red cuts (holes before outlines). DXF layers ENGRAVE, SCORE, CUT, JIG; photos are left out of DXF with a warning.
- SHEETS.txt and the build guide say what is engraved where, which panels need the flip pass and the colour key; estimates add engraved area and score length. Part-name labels are unchanged.

## Preview

Burnt texture (dark on wood, frosted on acrylic) on the right face of each panel, score lines as thin dark lines, cut-throughs as real holes; follows the exploded view; a Show-menu switch hides it.

## Code

`geometry/engrave/` (`fonts.ts`, `images.ts`, `place.ts`, `checks.ts`), `ui/EngraveView.tsx`; small additions to `build.ts`, `export/laser.ts`, `Viewer3D.tsx`, `config.ts`, `guide.ts`.

## Tests

Text outlines and single-line fonts; placement, mirroring and split sharing; cut-through holes and each warning and fix; flip sheets and left/right split; SVG/DXF layers and order; photos dropped from DXF; old designs and share links. Checked in the app: the Engrave tab, adding and moving text and an image, the 3D view.
