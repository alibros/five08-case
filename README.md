# Five08 Case

A browser app for designing Eurorack cases. It generates laser-cut sheets (SVG and DXF) or 3D-print parts (STL). It is one of the [Five08](https://github.com/alibros/five08) Eurorack tools, shares the family's look (`app/src/five08/tokens.css`, copied from the Five08 panel designer), and is served at `/case/` on the Five08 site.

```bash
cd app
npm install
npm run dev     # http://localhost:5173/case/
npm test        # geometry, joints, packing, config, STL and 40 seeded random cases (Vitest)
npm run smoke   # builds every preset in Node and prints sizes and warnings
npx tsx scripts/sheets.ts stepped9u /tmp/out   # writes a preset's laser sheets as SVG
```

## What it does

Warnings appear under the view with a fix button that makes the change for you: more space below, a gap before a row, moving a connector or the PSU, a hand-hold size that fits, bolt-on handles, plywood for living hinges and so on. A fix is only offered once it has been tried, on the panel itself or by rebuilding the case, and shown to clear the warning without raising a new one; when nothing gentler works, the last resort is to leave the part out (an external PSU, no handles). Undo takes any fix back. The one warning with no fix is a part too big for the bed, which is down to your machine.

- **Layout:**
  - Width in HP, with presets for 42, 62, 84, 104, 126 and 168, or any value.
  - Any number of 3U and Intellijel 1U rows, ordered front to back. Each row has its own angle (0° flat to 110°: past upright its top leans towards you, for a row above eye level) and an optional covered gap before it.
  - Case shapes (flat, angled, stepped, curved, tiered, upright, overhang) drawn from your own rows: picking one sets only the row angles, so the width, the rows and an imported rack stay as they are.
  - Warns when rows collide.
  - Import a rack from ModularGrid: paste the rack's link, or drop the rack page saved from your browser. The width, the rows (1U and 3U, front to back) and each row's depth (its deepest module plus 5 mm for the power cable) come from the rack. Your modules are drawn at their places in the 3D view with their real depths, a module deeper than its row is a warning with a fix, and the notes add up their current draw. ModularGrid has no public API: the import reads the data embedded in the rack page, which can change without notice, and the rack must be public. Pasting a link works from `npm run dev`, `npm run preview` or a Vercel deployment, whose server fetches the page (ModularGrid doesn't allow cross-site requests); a static copy of the app elsewhere takes the saved page instead.
- **Depth and power:**
  - Usable module depth and space below the modules.
  - Power: space for a power supply (on the floor at the back or front, or standing against the back wall) and, separately, bus boards (one behind or under each row, or one shared board on the floor or back wall), each at the left, centre or right. Bus boards behind the rows make the case deeper by their stack height. Every space is checked against the modules, rails, walls and each other, with the extra space below it would take.
  - Back panel: any number of cut-outs (DC jack, IEC C14 inlet with its screw holes, IEC inlet with fuse and switch, rocker switch, MIDI DIN, D-size USB/XLR, 3.5 and 6.35 mm jacks, cable slots, plain holes). Each goes in the back wall, or on the left or right side panel, where it is placed low towards the back, clear of joints, rails and the PSU. Optional vent slots keep clear of them.
- **Rails:**
  - Doepfer/Vector-style or Tiptop Z-Rails: the side panels get holes for the rail-end screws.
  - 3D-printed rails, 10 × 20 mm: an M3 nut channel (with room under the nuts for screw tips) or self-tapping holes. They are split to fit the selected printer's bed, straight or corner to corner, into whichever number of segments prints on the fewest plates (fewest joints on a tie). Segments meet in glued 32 mm scarf joints: a long joint across the rail's width with about four times a butt joint's glue face, a vertical face so it prints without overhangs, blunted at the tips. A support goes under every joint (when supports are automatic), so no joint carries the modules in bending; supports set by hand that leave a joint unsupported raise a warning with a fix. Over 104 HP between supports you are warned that they sag.
- **Structure:** wide cases get supports: ribs between the side panels, shaped like the case's side profile round the modules, rails and power, that stiffen the floor, back and top and hold the rails up halfway along. They're added automatically once a wall would span more than the sheet can (430 mm of 3 mm sheet, 600 mm of 6 mm, 450 mm of print), or you set none to three. Laser ribs have tabs glued through slots in the walls; printed ones are part of the body, and the body is never cut through one.
- **Extras:**
  - A top that follows the rows, sits flat (somewhere to put things) or slopes at an angle you set, behind the last row.
  - A gap between rows is closed by a filler strip level with the module panels.
  - Handles, either a hand-hold (a rounded slot cut through each side panel to lift the case by) or two holes in each side panel for a bought cabinet or case handle, screwed on with M4 screws. Either goes as high on the panel as it can, clear of the rails, joints, and (for a hand-hold, which your fingers have to reach through) the modules and power; when it doesn't fit, a warning offers a smaller one or the other kind.
  - A lid is switched off for now. Its geometry is still in the code (`profile.ts`, `build.ts`), and designs saved with one open without it.
  - Corner radius, side lip and side margin.
- **Engraving (laser):** the Engrave tab puts text and images on any panel, on its outside or inside face. Pick a panel and a face, then drag items to move them, pull a corner to resize and the dot to turn them, on the panel drawn to scale with the places a cut-through can't go hatched.
  - Text in thirteen open-licence fonts: nine outline fonts (Inter, Roboto Slab, Playfair Display, JetBrains Mono, Bebas Neue, Stardos Stencil, Orbitron, Dancing Script) and four single-line engraving fonts (Hershey and EMS), several lines, alignment and spacing. Text is turned into outlines in the app, so it comes out the same in any laser program.
  - Images: SVG art stays vector; a photo (PNG, JPG) is kept as a small greyscale picture for filled engraving, or traced into outlines at a threshold you set so it can be scored or cut.
  - Each item is filled (burnt in), scored (a thin line) or cut through. Cut-throughs are checked: too close to an edge, joint, slot or screw hole, middles that would fall out (the fix is the stencil font), and strokes too fine to cut, each with a fix.
  - A panel engraved on one face goes on the sheet with that face up (mirrored when that is its inside). Engraved on both faces, it also gets a flip sheet: a jig of the parts' mirrored outlines to cut from scrap, with the undersides' engraving over it. Left and right side panels with different designs become separate parts; a split panel shares its design between its pieces.
  - SVG sheets use colours laser programs map to operations (greyscale photos, blue fill, green score, red cut, in that order); DXF has ENGRAVE, SCORE, CUT and JIG layers (photos are SVG only). The 3D view shows the engraving on the panels (a Show-menu switch hides it), and share links leave photos out. Printed cases keep the designs but don't engrave them yet.
- **Laser output:**
  - Side panels meet the walls in one of three ways: through tabs pulled tight with M3 T-bolts, through tabs glued in, or flush finger joints (a classic box look; side margin and corner radius are dropped).
  - Wall corners can be butt joints held by the sides, interlocking finger joints (square corners), or living hinges: front, floor and back become one wrap panel with slit patterns that bends round rounded side panels (plywood only; bend radius is adjustable).
  - Windows cut through the panels, each panel with its own shape, size and bar width, or a preset (Balanced, Lightest), kept separately from a printed case's. Any shape on any panel (diamonds, slots, honeycomb, circles), since every panel is a flat sheet. Windows are laid out on the pieces as split for the sheet, so they stay a solid border clear of seams, dovetails, tabs, slots, T-bolt slots, support slots, rail holes, hand-holds and connectors; on walls also of the corners and living hinges, and on every panel of its engraving. Left and right side panels with different windows become separate parts. Bars too thin for the window size raise a warning with a fix.
  - Kerf compensation.
  - The preview looks like the material: birch plywood with grain and scorched, layered cut edges, or flat brown MDF, either one natural, stained or painted; or acrylic in any of the common cast colours (clear, frosted, smoke, fluorescent with glowing edges…) or your own.
- **Colour:** one colour for the whole case, or panel by panel: pick a colour and click panels in the 3D view to paint them. 3D prints show in one filament colour (the rails can differ), with a switch to show the print pieces in colours again. Acrylic colours are cut on their own sheets and bought separately; filament is estimated per colour; stains and paints go on the shopping list. The side profile and cut sheets use the same colours, and the cut files themselves never change.
- **Bought parts in 3D:** rails are drawn as they look (Doepfer/Vector extrusion with its threaded strip, Tiptop Z-rails with tapped holes, printed rails with their nut channel or pilot holes), with the end screws on the outside of the side panels. Power supplies are modelled by type (GST60A12 brick, RT-65B with its perforated cover and terminal block, TPS80W board) and bus boards as boards on standoffs with shrouded 16-pin headers, each mounted the way it is placed (on the floor, on the back wall or behind a row). They fill the same spaces the checks use, and a Power switch in the Show menu hides them.
  - Tabs, fingers and T-bolts keep a web of material (1.5 × sheet thickness, at least 4.5 mm) to the rail-end screws and the panel edge; short walls still get a bolt. Bolt lengths are stock sizes and the slots are cut to suit.
  - Living hinges: every other row of slits runs out through the panel edges, so no solid strip has to bend.
  - Living hinges: the wrap runs in one panel from the front edge under the first row to the top behind the last, and each end finishes in a flat that tabs into the side panels and sits against a row's rail, never a loose flap. An end bend tightens to leave that flat room for its tabs (down to 5 × sheet thickness). An end too short to hold even then is left out: the wrap stops square at the floor or back wall, and a note says where the gap is. A wrap too long for the sheet is split along its length, never through its hinges, and in the exploded view it stays in one piece.
  - Any panel bigger than the bed, side panels included, is split with dovetails. Seams keep 2 × sheet thickness clear of holes and slots. Where walls are cut across the width is up to you: near one end (automatic: where they carry least bending), near both ends for a symmetric case, evenly, at the left or right end, or at your own positions; a position that leaves a piece too long for the sheet is a warning with a fix. The same setting places the cuts across a 3D-printed body.
  - Parts are packed onto sheets sized to your machine, 1 mm from the edge of the cut area, holes cut before outlines.
- **Extras in the editor:**
  - Per-row module depth, back-wall ventilation slots and engraved part names.
  - Undo/redo (⌘Z / ⇧⌘Z), save and open `.case.json` files, and share links that carry the whole design.
  - An exploded 3D view and front, side, top and 3/4 camera presets; hover any part to see its name.
  - A realistic room (Show menu): the case on a charcoal-and-oak desk in a home electronic-music studio. On the desk: an audio interface, headphones on a stand, a mug, a notebook and patch cables, for scale. Behind it, a pair of 3-way midfield monitors on steel stands; beside it, a rack of outboard gear with a drum machine on top and a vocal mic on a boom stand. Two synths on a two-tier X-stand stand against the wall past the window, with a tall shelf of gear (a drum machine, a semi-modular synth, records and books) across from them, and another semi-modular sits on the record shelf. Round it: a treated wall (wood slats under a warm LED cove, a pegboard of patch cables, an absorber, a neon, corner bass traps), a sofa under a skyline diffuser, a lounge chair, plants, a vintage rug on a parquet floor, a shelf of records, a sideboard with a turntable, a record crate and framed records, a door and a window whose daylight casts soft shadows. The room is laid out round how far the camera can back off, so you can orbit right round the case at any zoom without meeting a wall. It loads only when switched on (about 15 MB). The sofa, lounge chair, plants and sideboard models and the parquet and wool textures are from [Poly Haven](https://polyhaven.com) (CC0); everything else is built in code at real size.
  - Light and dark themes (follows the system, or pick one with the ◐ button), and number keys to switch tabs.
  - A build guide tab with a shopping list (bolts, nuts, inserts, rails in stock lengths, screws with lengths, pins) and assembly steps; both also go into the exported README.
  - Fit tests to make first: a laser coupon whose snuggest slot tells you the real sheet thickness and whose snug plug tells you the kerf, and printed rail and tongue-and-groove offcuts.
  - Estimates: sheet use, metres of cutting, or grams of filament.
- **3D-print output:**
  - The body is cut into sections that fit the bed, always at least once across the width so each side panel prints face down with nothing to bridge. Front-to-back and top-to-bottom cuts only go through sections still too big, and keep 10 mm clear of the rail screws.
  - Sections joined across the width in one of five ways. Two come apart again: M3 bolts and nuts through internal flange lugs, one round each bolt (chamfered underneath so they print without support), or M3 screws into brass heat-set inserts melted into those lugs (no nuts to hold; the threads stand up to taking it apart again and again). Three are glued with a clean outside: a tongue and groove round the walls (the most glue area and the stiffest; needs walls of 3.6 mm or more), interlocking fingers in the walls (self-aligning, any wall thickness), or filament dowel pins round the walls (simplest, weakest). Cuts front-to-back or top-to-bottom (when the side profile is bigger than the bed) get the same joint in the walls: fingers (angled at 45° so they print without support; the pieces slide together along that angle), a tongue running up each wall, or lugs inside the walls with a bolt or a screw into an insert along the seam (bevelled underneath), and the side panels, which carry the case, interlock with fingers in their own plane between the walls (printed flat like the panel, and they let the pieces slide together straight or at the 45°); the pins joint uses pins all round. In the exploded view, pieces only move apart along the axes they were cut on.
  - Wall corners can be square or rounded.
  - Windows through the panels, each panel with its own shape, size and bar width, or a preset (Balanced: big diamonds in the floor and back, less plastic and a little faster; Lightest: every panel, the least plastic but more travel). Upright panels (floor, back, front, top) only get shapes that print without support, diamonds and pointed slots; the side panels, which print flat, can also have honeycomb or circles. Windows keep a solid border, stay clear of the seams' joints (both ways), supports, connectors, power on the floor, rails, screws and hand-holds, and only whole windows are made; bars too thin for the window size, or a panel opened too far, raise a warning with a fix.
  - Printed rails are only as deep as their span needs (20 mm from 84 HP up, down to 14 mm for short cases) while staying at least as stiff as a 20 mm rail at 84 HP.
  - Side panels can be flush with the walls (no side margin).
  - Each STL is saved in its print orientation, and the Print parts tab lays every part out on build plates the size of your bed: how many plates the build takes, what goes on each and how tall it is, and one STL per plate with the parts in place. Rail segments too long to lie straight go corner to corner, several side by side.

## Deploying

The app builds into `app/dist/case/` (`npm run build`) with `/case/` as its base path, so the same build works on its own and behind the Five08 site. On Vercel, make a project with `app` as its root directory: `app/vercel.json` sets the security headers, sends `/` to `/case/`, and forwards `/case/modulargrid/*` to ModularGrid so pasting a rack link works once deployed. The Five08 site forwards `/case/*` to that project.

## Where things live

| Path | What |
|---|---|
| `docs/research.md` | Eurorack, rail, laser and printer reference numbers, with sources |
| `app/src/model/specs.ts` | Constants used by the geometry (formats, rails, machines, materials, printers) |
| `app/src/model/config.ts` | Design parameters, defaults, case shapes and example layouts |
| `app/src/geometry/supports.ts` | Ribs between the side panels of wide cases |
| `app/src/geometry/engrave/` | Engraving: fonts and text layout, SVG paths, placing items on panel faces, cut-through checks |
| `docs/superpowers/specs/` | Design notes for larger features |
| `app/src/geometry/profile.ts` | Side-profile maths: rows, envelope, walls, lid |
| `app/src/geometry/build.ts` | Turns a profile into flat parts, printable solids, preview meshes and the shopping list (Manifold WASM) |
| `app/src/geometry/panels.ts`, `flatten.ts`, `print.ts` | Joint and hinge layouts; splitting flat parts to fit the sheet; 3D-print bodies, seams and rails |
| `app/src/geometry/testPieces.ts` | Laser and print fit tests |
| `app/src/geometry/worker.ts` | Runs builds in a Web Worker so the editor stays responsive |
| `app/src/model/guide.ts` | Assembly steps for the current design |
| `app/src/export/` | Sheet packing, build-plate packing, SVG/DXF/STL writers, zip export |
| `app/src/ui/` | Controls, 3D viewer, side profile, sheet and part views, the Engrave tab and image import |

## Check before cutting

- Measure your sheet thickness and test the kerf on scrap. 3 mm ply is often 2.9–3.4 mm.
- No cross-section is published for Doepfer/Vector rails. Measure where the end-screw channel sits and set *End screw depth*.
- Vector rails can be M2.5 rather than M3.

## Licence

MIT, see [LICENSE](LICENSE). The room's furniture, plant models and the parquet and wool textures are from [Poly Haven](https://polyhaven.com) (CC0). The bundled fonts are under the SIL Open Font Licence (Inter, Roboto Slab, Playfair Display, JetBrains Mono, Bebas Neue, Stardos Stencil, Orbitron, Dancing Script, Barlow, IBM Plex Mono); the Hershey and EMS engraving fonts come from the `hersheytext` package under its own licence.
