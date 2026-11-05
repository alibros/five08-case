# Eurorack case design: reference numbers

All values are in mm unless stated otherwise. Each value carries a confidence tag:
- **[S]**: stated in a manufacturer spec or drawing.
- **[C]**: community or retailer source, or several sources that agree.
- **[D]**: derived here by arithmetic from [S] values.
- **[J]**: engineering judgement or convention with no hard source. Treat these as defaults the user can change.

Researched 2026-11.

---

## 1. Eurorack 3U mechanics (Doepfer A-100)

Sources: Doepfer A-100 construction details, https://www.doepfer.de/a100_man/a100m_e.htm, and its hole drawing https://www.doepfer.de/a100_man/A100FP.gif. Intellijel diagram: https://intellijel.com/wp-content/uploads/2016/02/1U-vs.-3U-01.png. SDIY wiki: https://sdiy.info/wiki/Eurorack_parts

| Item | Value | Tag | Notes |
|---|---|---|---|
| HP pitch | 5.08 (0.2") | S | |
| Rack unit (1U) | 44.45 | S | |
| 3U envelope | 133.35 | S | Doepfer rounds this to 133.4 |
| Panel height | 128.5 | S | Shorter than 3U so it clears the rail lip |
| Panel thickness | 2.0 (Al) | S | Other makers range from 1.6 to 3.2 |
| Mounting hole Ø | 3.2 | S | Doepfer drawing |
| Hole centre from panel bottom/top edge | 3.0 | S | Holes sit at y = 3.0 and y = 125.5 |
| **Vertical hole centre-to-centre** | **122.5** | S | Equals the rail threaded-strip centreline spacing |
| Hole centre from panel left edge | 7.5 | S | Doepfer drawing and Intellijel. The SDIY wiki says 7.45; an old revision says 7.62. Use 7.5 |
| Horizontal hole spacing | N × 5.08 | S | Right hole x = 7.5 + N·5.08 |
| Holes per panel | 2 up to about 10 HP, 4 above that | S | |
| Module screws | M3×6 DIN 7985 pan head | S | |
| Panel width (nominal) | HP × 5.08 | S | |
| Panel width (actual Doepfer) | Nominal minus 0.08 to 0.5 | S | 1HP = 5.00, 2HP = 9.80, 4HP = 20.0, 8HP = 40.3, 10HP = 50.5, 12HP = 60.6, 16HP = 80.9, 20HP = 101.3, 42HP = 213.0 |
| Typical 3U PCB height | 110.0 | S | Intellijel diagram |
| 84 HP usable width | 426.4 to 426.72 | S | Doepfer gives 426.4; 84 × 5.08 = 426.72 |

**Rail geometry for one 3U row** (centre the panel in the 133.35 envelope):

| Item | Value | Tag |
|---|---|---|
| Margin from panel edge to envelope edge | (133.35 − 128.5)/2 = 2.425 | D |
| Hole/strip centreline from envelope edge | 2.425 + 3.0 = **5.425** | D |
| Hole/strip centreline spacing (top rail to bottom rail) | **122.5** | S |
| Slack between 133.35 and 122.5 | 10.85, taken up by the rails and lip | C (synthracks) |

**Clear space between rails** (inner face to inner face, from manufacturer drawings via the SDIY wiki):

| Rail | Clear space | Tag |
|---|---|---|
| Schroff | 112.2 | C |
| Gie-Tec, Tiptop Z-Rail, Proma | 112.5 | C |
| Vector (no lip) | 115.1 | C |

- **Design rule [J]:** fix the hole centrelines 122.5 apart and keep the inner clear space at 112.5 or more. Leave the PCB area (110) free of anything else. The SDIY wiki advises "a little more clearance" than the nominal figures.
- The Tiptop Z-Rail face is 10.0 high with the strip slot centred, so 122.5 − 10 = 112.5, which matches the clear space [D].

---

## 2. 1U formats

### Intellijel 1U [S]

Source: https://intellijel.com/wp-content/uploads/2016/02/1U-HOLES-01-01.png and https://intellijel.com/wp-content/uploads/2016/02/1U-vs.-3U-01.png

| Item | Value |
|---|---|
| Row envelope (1U) | 44.45 |
| Panel height | 39.65 |
| Hole centre-to-centre (vertical) | 33.65 |
| Hole centre from panel top/bottom edge | 3.0 |
| Hole centre from panel left edge | 7.5 |
| Hole Ø | 3.2 (4 holes). One user reports the holes are oval in practice; this is unverified |
| Typical PCB height | 22.5 |
| Margin from panel to envelope | (44.45 − 39.65)/2 = 2.4 [D] |
| Hole centreline from envelope edge | 5.4 [D] (the 3U figure is 5.425, so the same rails work) |
| Clear space between 10 mm-face rails | 33.65 − 10 = 23.65 [D] |

Depth: the Intellijel PE-1 1U power entry is 30 deep [C]. Most Intellijel 1U modules are labelled "skiff friendly" [C].

### Pulp Logic 1U (for later)

Source: https://pulplogic.com/1u_tiles/

| Item | Value | Tag |
|---|---|---|
| Tile height | 1.700" = 43.18 | S |
| Width | 0.200"/HP. Tiles come in multiples of 6 HP (1.200"); tolerance +0 / −0.020" | S |
| Thickness | 0.062" (1.6) | S |
| Recommended max rail width | 0.300" = 7.62; wider rails interfere | S |
| Fit | A 3U row (128.5 panel) plus a PL 1U row together fill 4U = 177.8 | S |
| Hole positions and spacing | **Unknown.** They are in a 1:1 drill template on the Pulp Logic site, not in text | — |

Intellijel and Pulp Logic tiles are not interchangeable: an Intellijel tile fits a PL row but not the reverse [C].

---

## 3. Rails

### Overview

Sources: https://sdiy.info/wiki/Eurorack_parts and https://synthracks.com/blog/eurorack-rails-diy-guide

| Rail | Module thread | End-fixing screw (into the side panel) | Lip | Notes |
|---|---|---|---|---|
| Doepfer, Gie-Tec | M3 (sliding nuts or threaded strip) | **M5**, self-tapping into the centre channel at the rail end. Doepfer DIY kit uses M5×20 [S] | 1.2 | About 42 M3 nuts per 84 HP rail in the Doepfer kit |
| Schroff | M3 *or* M2.5 (check the variant) | **M4** | 1.2 | |
| Vector T-strut | M2.5 strip or 4-40 nuts | M5 (10-32 UNF) | none | |
| Tiptop Z-Rail | M3 threaded strip at 5.08 pitch | **M4**, tapping hole Ø3.3 in the profile [S] | yes | |
| SynthRacks | M3 | M5 | yes | |

Sources for the table: Doepfer DIY Kit 1 manual (https://www.allfordj.ru/upload/iblock/b05/rukovodstvo_polzovatelya_doepfer_a_100diy1_do_it_yourself_kit_1.pdf), https://synthracks.com/eurorack-rails, and https://schneidersladen.de/en/sb-rail-19-with-lip (5 mm self-cutting screw, M5×20).

### Tiptop Z-Rail profile [S]

Source: http://www.tiptopaudio.com/manuals/z-rails.pdf

| Item | Value |
|---|---|
| Overall section | **10.0 × 23.8.** The 10.0 side is the front face that panels screw onto, so it is the rail height in the case's vertical direction. The 23.8 side is the depth from front to back |
| Strip slot | T-slot with a **4.0 opening** in the front face, widening to **6.5** inside. The opening sits 3.0 from one edge, so it is centred in the 10.0 face |
| Lip | 1.2 thick. The drawing also shows a 2.8 dimension at the lip; my reading is that the lip protrudes about 2.8 forward, so the panel face sits recessed [J: interpretation] |
| End screw channel | M4 tapping hole Ø3.3, about 5.0 from the face edge (mid-height). It is in the rear half of the 23.8 depth; I could not read the exact depth position [uncertain] |
| Rear flange | 1.2 × 6.0 at the rear |
| Lengths | 84 HP = 427, 104 HP = 528.3, 126 HP = 640, 168 HP = 853.4 |
| Threaded strip | Mild steel, M3 tapped at 5.08 pitch |

- The full Doepfer, Gie-Tec, Schroff and Vector cross-sections were not found in text form. Doepfer's A100G6 PDF and the Vector TS169 PDF contain drawings, but the Vector one is only on the Internet Archive.
- **For the app [J]:** use a generic rail envelope of **10 (face) × 24 (depth)**, with the strip centred in the face 5.0 from either edge.

### Threaded strip and nuts

| Part | Size | Tag |
|---|---|---|
| M3 strip, generic | 5 W × 2 T, 5.08 pitch | C (https://reverb.com/item/94735274-2-x-84hp-m3-3mm-eurorack-threaded-nut-strips-pair) |
| Schroff 84 HP strip length | 431.3 | C |
| Sliding nut (Elby) | 1 HP piece | C |

### Rail and screw-hole lengths

- Rail length = HP × 5.08: 60 HP = 304.8, 84 = 426.72, 104 = 528.32, 110 = 558.8, 126 = 640.08, 168 = 853.44 [C].
- **Internal width between side panels = rail length [J].** Add 0 to +1 so that full rows are not tight.
- Module screw length for a 2 mm panel: M3×6, or M3×8 with a washer. An M3×10 may bottom out in Gie-Tec rails [C].

### DIY 3D-printed rails (community practice)

| Approach | Details | Tag |
|---|---|---|
| Continuous T-slot for M3 square nuts | DIN 562 thin square nut: 5.5 AF × 1.8 thick. A printed slot about 5.8 wide × 2.1 deep, with an opening about 3.4 wide. Nuts slide to any 5.08 position | C (lookmumnocomputer thread https://lookmumnocomputer.discourse.group/t/3d-printed-rails/2111) / J (dims) |
| Slot sized for a commercial M3 strip | Slot about 5.4 × 2.3, opening about 3.4. Gives a true 5.08 grid and metal threads | J |
| Holes tapped directly into the print | Ø2.5 to 2.7 holes at 5.08 pitch, self-tapping M3 in PETG | C |
| Heat-set inserts | Fine for attaching the rail to the side panel (rail ends) and for a fixed pattern of panel holes. An insert at every 1 HP is impractical: the 4.0 hole plus a 1.6 minimum wall needs about 5.6 pitch, which is more than 5.08 | D |
| Section | Use about 10 face × 15 to 24 deep. PETG or ASA rather than PLA, and a stiff filament (CF-PLA or PETG-CF) for long spans | C/J |
| **App rail [D/J]** | 10 × 20. Beam estimate (PETG E ≈ 1.8 GPa, 17 g per HP of modules, ends screwed only): about 0.8 mm sag at 84 HP and 2 mm at 104 HP, against about 4 and 9 mm for a 10 × 12 bar. Over 104 HP it needs a mid support | D/J |
| Splitting | 84 HP (426.7) fits no common bed, so rails must be split into at most 42 HP segments (213.4). Join them with a lap or dovetail plus an M3 bolt | D |

---

## 4. Depth, PSUs and bus boards

### Module depth

| Item | Value | Tag |
|---|---|---|
| "Skiff friendly" | No standard. It usually means 40 or less, and some skiffs allow 45 | C (https://modulargrid.net/p/forum/posts/view/34484) |
| Average module depth | About 40 | C |
| Power cable and header behind the PCB | Allow about 10 to 15 extra on modules with rear headers | J |

### Commercial case depths for calibration

| Case | Internal or usable depth | Tag |
|---|---|---|
| Behringer Eurorack 104 | 38 internal | C |
| Erica 2×84 HP skiff | 55 internal; 42 over the PCB and 33 over the PSU | C |
| Erica 6U/3U skiffs | 60 internal, modules up to 45 | C |
| Intellijel Palette | 45 max module depth | C |
| Make Noise Skiff | 65 internal | C |
| Tiptop Mantis | 50 upper row, 61 lower row (about 45 at the leg recesses) | C |
| Make Noise 7U | 50 to 63.5 | C |
| Intellijel 7U Performance Gen 2 | 73 max; 43 over the audio board, 50 over the PSU | C |
| Doepfer LC9 | About 100 to 110 usable (about 80 over the PSU); 160 external | C |

**App presets [J]:**
- Skiff: 40 to 45 usable.
- Standard: 60 to 65.
- Deep: 90 to 110.

In each case, usable depth = internal depth − bus board stack − PSU zone.

### PSU options (footprints)

| PSU | Format | Footprint | Tag / source |
|---|---|---|---|
| Tiptop uZeus | 4 HP 3U module | 34 to 36 deep. Uses an external 12 V brick, 1 A standard or 3 A Boost | C (ModularGrid, Thomann) |
| 4ms Row Power 25 / 35 / 45 | 4 HP 3U module | 25.6 to 27 deep (with connectors). 2.1 mm DC jack | C |
| Intellijel PE-1 + TPS80W | 8 HP 1U entry module plus internal bus/PSU board | Entry module 30 deep. TPS80W board about 340 × 80 footprint, ≤20 high | C |
| Konstant Lab 1U PWR | 22 HP 1U | 32 deep. Brick: Meanwell GSM60A18-P1J | C |
| Konstant Lab StrongPWR | 4 HP 3U | 32 deep | C |
| Meanwell GST60A12-P1J (external brick) | Desktop adapter | 125 × 50 × 31.5. 5.5/2.1 mm plug | C |
| Mean Well RT-65B | Enclosed mains supply, +5 / +12 / −12 V, 64.6 W | 129 × 98 × 38 (RS, Openelab; Jameco gives 5.1 × 3.9 × 1.5 in) | C (https://no.rs-online.com/web/p/switching-power-supplies/0413645) |

### Bus boards

| Board | Size (L × W × H) | Tag |
|---|---|---|
| Doepfer A-100 Bus V6 | 391 × 42 × 20, excluding spacers and cable connectors | S (https://doepfer.de/a100z_e.htm) |
| Konstant Lab busboard | 390 × 30.5 × 11 (18 at the wire entry) | C |
| Doepfer A-100 SSB | 270 × 55 × 35, Ø3 mounting holes | S |

- Bus boards are mounted on M3 standoffs [C], usually 6 to 10 long [J].
- PCB thickness is 1.6 [J, standard FR4].
- Budget for the stack [J]: about 10 standoff + 1.6 PCB + about 9 for the shrouded 16-pin header. That is roughly 20 from the floor to the header top, plus about 10 for the ribbon bend.
- **App bus presets [J]:** the height is the whole stack, so Doepfer V6 = 20 + 10 standoffs = 30, Konstant = 18 (at the wire entry) + 10 = 28.

---

## 5. Case geometries

There is no standard for angles. Commercial examples:
- Tiptop Mantis: 0°, 45° or 90° via its legs [C].
- Intellijel 7U Performance: fixed internal legs, not a stated angle [C].
- Arturia RackBrute: continuously adjustable via the handle stand [C].
- Generic tilt stands: up to 30° [C].

| Geometry | Default and range | Tag |
|---|---|---|
| Flat skiff | 0° (range 0 to 10°). External height = depth + floor + top | J |
| Desktop wedge, base row | 10 to 20° | J (convention, unsourced) |
| Upper rows (stepped or tiered) | 30 to 60° | J |
| Vertical or studio | 70 to 90° | J |
| Mantis-style | 45° | C |
| Stepped 2-row (6U) and 3-row (9U) | Each row is a 133.35 × depth box rotated by θᵢ and stacked. Row i's top-rear corner is row i+1's bottom-front pivot. Check that the depth volumes do not collide | D/J |
| Rows sharing one plane (e.g. 6U) | Row pitch 133.35; a rail between two rows can be shared (back-to-back rails) | D |

**Lids [C]:**
- Erica 2×104 travel case: 59 lid depth over a 67 case.
- Decksaver Mantis cover: 55 clearance "for patch cables".
- Right-angle low-profile cables: 12 above the panel.

**App default [J]:**
- Lid clearance 55 to 60 when patched.
- Lid clearance 30 to 35 for knobs only.

**Handles [J]:**
- Side-panel cut-out handle about 100 × 25 slot.
- Or a bolted strap or recessed handle with M4/M5 hardware.
- Keep handle cut-outs clear of the rail end screws, which sit about 5 from the rail face edge.

---

## 6. Laser cutting

### Machine bed sizes

| Machine | Cut area (W × D) | Tag / source |
|---|---|---|
| Glowforge Basic / Plus | 495 × 279 (19.5" × 11"). Max material 515 × 455 | S (https://catalog-ecomm-core-production.glowforge.com/tech-specs) |
| Glowforge Pro | 495 × 279, with passthrough for unlimited depth (stock ≤6.3 thick through the slot) | S |
| Glowforge Aura | 12" × 12" = 304.8 × 304.8. About 292 × 292 is practical | S/C |
| Glowforge Spark | 8.5" × 11" ≈ 216 × 279 | C (unverified) |
| xTool M1 | 385 × 300 laser, 365 × 300 blade | C |
| xTool M1 Ultra | 300 × 300 | C |
| xTool S1 | 498 × 319 (40 W). Some listings say 498 × 330 | C |
| xTool P2 / P2S | 600 × 305 to 308, with passthrough | C |
| xTool F1 | 115 × 115 | C |
| xTool F1 Ultra | 220 × 220 (220 × 500 with conveyor) | C |
| xTool F1 Lite / F2 | 115 × 115, like the F1 (115 × 400 with the slide extension) | C (reseller listings) |
| xTool F2 Ultra | 220 × 220 (220 × 500 with conveyor); the F2 Ultra UV is 200 × 200 | S (https://www.xtool.com/pages/xtool-f2-ultra-60w-mopa-40w-diode-dual-laser-engraver) |
| xTool M1 Ultra | 300 × 300 (laser) | C (https://www.xtool.com/pages/laser-machine-comparison) |
| xTool M2 | 426 × 320 with the 10 W / 20 W diode (412 × 310 with the 3 W IR; inkjet 300 × 294) | C (https://www.techradar.com/pro/xtool-m2-laser-cutter-and-engraver-review) |
| xTool P3 | 36" × 18" ≈ 914 × 457 | C (single listing; check xtool.com) |
| Bambu Lab R1 (55 W CO₂) | 600 × 300; stock up to 3000 long with the conveyor | S (https://bambulab.com/en-us/support/buying-guide) |
| Bambu H2D / H2C laser module | 310 × 270 with the 10 W, 310 × 250 with the 40 W. H2C assumed the same as H2D (same frame; no H2C figure published that I found) | S (https://bambulab.com/en/h2d/tech-specs) / D |
| Bambu H2S laser module | 310 × 260, 10 W only | S (https://bambulab.com/en-us/h2s/tech-specs) |
| K40 / OMTech K40+ | About 300 × 200 nominal (8" × 12") | C |
| Epilog Fusion Pro 48 | 48" × 36" = 1219 × 914, 12.25" (311) material height | S (https://www.epiloglaser.com/laser-machines/fusion-pro-laser-series/) |
| Epilog Fusion Pro 36 / 24 | 36" × 24" = 914 × 610; 24" × 24" = 610 × 610 | S (same page) |
| Epilog Fusion Pro 32 (discontinued) | 32" × 20" = 812 × 508 | C |
| Epilog Fusion Edge / Fusion Maker 12, 24, 36 | 610 × 305, 610 × 610, 914 × 610 (Maker is the legacy line, same tables) | S (https://www.epiloglaser.com/laser-machines/fusion-edge-laser-cutter-engraver/) |
| Epilog Helix 24, Zing 24, Mini 24, Zing 16 (legacy) | 610 × 457; 610 × 305; 610 × 305; 406 × 305 | C (reseller listings) |
| OMTech 50 W | 500 × 300 | C (omtechlaser.com) |
| OMTech 60 W (MF1624) | 600 × 400 | C |
| Ponoko | Sheets are 790 × 384 (largest, 100+ materials), 596 × 291 (35+ materials), 384 × 384, and 181 × 181 | C (https://help.ponoko.com/design/what-size-can-my-product-be) |

**Implication [D]:**
- An 84 HP rail-length part (about 427 + 2 × side thickness) does **not** fit Glowforge, xTool S1 or K40 in one piece.
- It fits P2 (600), OMTech 50/60 W and Ponoko 790.
- The app must split long panels (with a puzzle or finger splice) or warn when a part does not fit.

### Materials: nominal vs actual thickness

| Material | Actual | Tag |
|---|---|---|
| 1/8" or 3 mm Baltic birch | 3.0 nominal, about 2.9 to 3.4 measured (+0.3/−0.4) | C (KJP, Woodcraft) |
| 6 mm or 1/4" birch | 5.5 to 6.4 (+0.4/−0.5). Sellers report 6.2 to 6.3; US "1/4"" is often about 5.8 | C |
| 3 mm cast acrylic | About 2.8 to 3.2 | J |
| 3 / 6 mm MDF | ±0.2 | J |

**Rule:** the app must take *measured* thickness as an input, not nominal.

### Kerf (CO₂, full width)

| Material | Kerf | Tag |
|---|---|---|
| 3 mm birch ply | 0.20 (range 0.15 to 0.30) | C (Fab Academy measurements) |
| 3 mm MDF | 0.16 (range 0.14 to 0.28) | C |
| 1 to 3 mm acrylic | 0.18 | C |
| 5 to 8 mm acrylic | 0.21 | C |
| Diode lasers (xTool M1/S1, Aura) | Usually narrower, about 0.08 to 0.15 | J |

Kerf varies by machine, focus and power, so expose it as a parameter and suggest a test coupon.
- Fab Academy kerf table: https://fabacademy.org/2019/labs/oulu/students/perttu-piirainen/assignments/week04
- Other student data: https://fabacademy.org/2023/labs/sorbonne/students/clara-devanz/group_assignments/week03_group_assignment/

### Finger joints and kerf compensation

Source: boxes.py (https://raw.githubusercontent.com/florianfesti/boxes/master/boxes/edges.py and https://florianfesti.github.io/boxes/html/usermanual.html)

| Parameter | boxes.py default | Meaning |
|---|---|---|
| finger | 2.0 × t | Finger width |
| space | 2.0 × t | Gap width |
| surroundingspaces | 2.0 | Spaces at the start and end, in multiples of `space` |
| play | 0 | Extra clearance (× t) |
| burn | **0.1** | **Half the kerf (beam radius).** Each cut edge is offset outward by `burn`. Bigger = tighter. Tune in 0.005 to 0.01 steps. Use a smaller burn for acrylic (glue gap) and a larger one for wood press-fit |

**Rule [S/J]:**
- Finger width = 2 × t, or about 1.5 × t to 3 × t.
- Use an odd finger count per edge so both corners are fingers.
- Compensate by offsetting every outline by kerf/2.

### T-slot (captive nut and bolt) joint, M3

Sources: https://uoy.atlassian.net/wiki/x/OYDcAg (partly parsed) and ISO nut dimensions.

| Feature | Value | Tag |
|---|---|---|
| M3 hex nut (ISO 4032) | 5.5 AF × 2.4 | S (standard) |
| M3 square nut, thin (DIN 562) | 5.5 × 1.8 | S |
| M3 square nut (DIN 557) | 5.5 × 2.4 | S |
| Bolt slot width (in the edge of the mating panel) | 3.0 to 3.2. Use 3.2 for clearance, 3.0 to grip in acrylic | C/J |
| Nut pocket width (across the slot) | 5.6 to 5.7, after kerf comp | C (uoy recommends ≈5.7 in acrylic) |
| Nut pocket length (along the slot) | Nut thickness + 0.1 to 0.2: 2.5 for hex, 1.9 for DIN 562 | J |
| Slot length from the edge | Screw length − t + 1. For example, M3×12 in 3 mm stock gives a 10 slot | C (uoy formula) |
| Nut pocket position | Its centre about 5 to 6 from the panel edge for M3×10/12 in 3 mm stock. It must sit at least 1 × t from the edge so the edge does not break out | J |
| Bolt hole in the through panel | 3.2 (ISO 273 fine) to 3.4 (medium) | S |

---

## 7. 3D printing

### Build volumes (X × Y × Z)

| Printer | Volume | Tag |
|---|---|---|
| Bambu A1 mini | 180 × 180 × 180 | C |
| Bambu A1 | 256 × 256 × 256 | C |
| Bambu P1S / X1C | 256 × 256 × 256 | C |
| Bambu H2D | 325 × 320 × 325 single nozzle; 300 × 320 × 325 for both nozzles; 350 is the combined reach | C |
| Bambu H2S | 340 × 320 × 340 (single nozzle) | S (https://bambulab.com/en-us/h2s/tech-specs) |
| Bambu H2C | 325 × 320 × 320 single nozzle (Tom's Hardware); 300 × 320 × 325 for both nozzles | C (https://www.tomshardware.com/3d-printing/bambu-lab-h2c-review) |
| Prusa MINI+ | 180 × 180 × 180 | S (prusa3d.com). The Prusa FAQ says 180 × 210 × 220, which looks like a copy error |
| Prusa MK4 / MK4S | 250 × 210 × 220 | S (https://help.prusa3d.com/article/faq-frequently-asked-questions_1932) |
| Prusa CORE One | 250 × 220 × 270 | S |
| Prusa CORE One L | 300 × 300 × 330 | S |
| Prusa XL | 360 × 360 × 360 | S |
| Creality Ender 3 V3 / V3 SE | 220 × 220 × 250 (the V3 KE is 220 × 220 × 240) | C (https://www.creality.com/pages/compare-ender-3-v3-series) |
| Creality K1 / K1C | 220 × 220 × 250 | C |
| Creality K1 Max | 300 × 300 × 300 | C |
| Voron 2.4 | 250³, 300³ or 350³ | C (Voron docs) |

**Implications [D]:**
- A 3U side panel is about 133.35 + walls by the depth. It fits on every bed.
- Rails or case lengths over the bed X or Y size (diagonal can add about 40%) must be split.
- A 42 HP segment (213.36) is the safe universal split for beds of 220 or more. Use 30 to 32 HP (152 to 163) for 180 beds.

### Design values

| Item | Value | Tag |
|---|---|---|
| Case wall thickness | 3 to 4. That is 4 or more perimeters with a 0.4 nozzle; use 5 to 6 for load-bearing side panels | J |
| Heat-set insert, M3 standard (CNC Kitchen, 5.7 long) | **Hole Ø4.0**, insert OD 4.6, **min wall 1.6**, hole depth 5.7 + about 1 | C (https://www.3djake.com/cnc-kitchen/threaded-inserts-m3-standard) |
| Heat-set insert, M3 short (3.0 long) | Hole Ø4.0, depth 3 + about 1 | C |
| Heat-set insert, M3 "Voron" (4.0 long, OD 5.0) | Hole Ø4.4, min wall 1.3 | C |
| Ruthex M3×5.7 | Same Ø4.0 class. Not officially confirmed | C/uncertain |
| M3 bolt clearance hole (printed) | 3.3 to 3.4 | C |
| M3 hex nut trap | 5.7 to 5.8 AF × 2.6 deep | J |
| Insert install temperature | Filament print temperature + 10 to 20 °C | C |
| Sliding fit clearance (per side) | 0.15 to 0.2 on Bambu-class printers; 0.3 to 0.4 on looser machines | C (https://wiki.cci.arts.ac.uk/books/digital-fabrication-lab/page/design-the-clearance-and-tolerance) |
| Press fit | 0 to 0.05 per side | C |
| Dovetail or puzzle joint clearance | 0.15 to 0.25 per side, with 10 to 15° flanks. Add an M3 bolt with an insert to lock it | J (no direct source) |
| Holes print undersize | A 10 hole prints at about 9.7. Expose a "hole compensation" parameter of about +0.2 to 0.3 | C |
| Material | PETG or ASA over PLA for heat (PSU) and creep; PLA is acceptable for skiffs | C |

**Splitting strategy [J]:**
- Split panels along a line between rows or at mid-width.
- Join with a dovetail or tongue-and-groove, plus 2 or more M3 bolts into Ø4.0 inserts. Inserts go on the thicker side, with walls of at least 1.6.

---

## 8. Panel connectors (back panel cut-outs)

Cut-outs vary by maker by a few tenths of a millimetre; check the drawing for the part you buy. Sources are retailer and distributor listings [C].

| Part | Cut-out used | Notes |
|---|---|---|
| IEC C14 inlet | 27.4 × 19.8, plus 2 × Ø3.2 at 40 centres (screw mount) | Snap-in listings: Bulgin PX0575 27.4 × 19.8 (1.0 panel), Qualtek 701W 27.2 × 19.7 (1.5 panel), Cliff CL191930 27.0 × 19.7 (0.8–1.1 panel), Schurter 1061 height 19.4 +0.2. Snap-in parts only suit thin panels, so the app assumes a screw-mount inlet. The 40 mm screw pitch is [J]: check yours |
| IEC C14 + fuse + switch | 47.2 × 28.3 | Inalways 0717 47.1 × 28.1 (1.0/1.2 panel); Maplin SE-AS-303 47.2 × 28.3; ISL MIS-I-80485 47.0 × 27.9; HiFi Collective 47 × 27 (≤1 mm). All snap-in for thin panels |
| Rocker switch (KCD1 size) | 19 × 13 | 21 × 15 switch bodies: Philippi and Maplin list 19 × 13; one KCD1 listing says 19 × 12 |
| 5-pin DIN (MIDI) | Ø16, plus 2 × Ø3.2 at 22 centres | Rean NYS325 Ø15, 22 mm screw spacing; Deltron Ø16; Maplin Ø15 with 21.4 pitch; Hirschmann MAB 5100 Ø18.1 |
| Neutrik D-size (USB, XLR, etherCON) | Ø24 | Standard D-size cut-out. The two M3 holes are not modelled (their pattern isn't confirmed here); mark them from the connector |
| 3.5 mm jack (Thonkiconn) | Ø6 | [C] |
| 6.35 mm jack | Ø9.5 (3/8") | [C] |

Sources: https://www.digikey.com/en/products/detail/bulgin/PX0575-30-PC/3962382, https://www.digikey.com/en/products/detail/qualtek/701W-15-21/273603, https://www.rapidonline.com/iec-inlet-fused-and-switched-74639, https://pro.maplin.co.uk/products/c14-iec-fused-and-switched-inlet-panel-mount-10a, https://hificollective.co.uk/components/combined-iec-fuseholder-switch-pannel-mount.html, https://www.philippi-online.de/en/produkt/rocker-switch-21-x-15mm-2/, https://www.audiophonics.fr/en/din-plug/rean-nys325-female-din-plug-5-pins-silver-plated-p-7370.html, https://technobotsonline.com/5-pin-180-deg-din-panel-mounting-socket-from-deltron.html, https://www.penn-elcom.com/1u-rack-panels-punched-for-16-x-d-series-connectors-r1269-1uk-16

---

## Open items and uncertainties

1. Pulp Logic 1U hole positions are not found. Use the drill template from pulplogic.com, or measure a tile.
2. Doepfer, Gie-Tec, Schroff and Vector rail cross-sections are not available as numbers. Only the Tiptop Z-Rail is fully dimensioned. Where the Z-Rail's M4 hole sits in the depth direction, and what the 2.8 lip dimension means, are my interpretation.
3. Angles for tiered cases are convention, not spec.
4. Some laser bed sizes are reseller figures; xTool's official spec page rate-limited me. The Glowforge Spark, xTool S1 depth (319 vs 330) and K40 sizes vary by listing.
5. Kerf, actual material thickness and 3D-print tolerances are machine- and batch-dependent. Make all of them user parameters with a test coupon.
