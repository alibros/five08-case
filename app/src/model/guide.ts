import type { Design } from '../geometry/build';
import type { CaseConfig } from './config';
import { CONNECTORS, RAILS, TONGUE_MIN_WALL, connectorName, railEndScrew, stockRailsFit } from './specs';

/** Step-by-step assembly instructions for the current design. */
export function buildSteps(cfg: CaseConfig, design: Design): string[] {
  const W = design.stats.internalWidth.toFixed(1);
  const rails = cfg.rows.length * 2;
  const ts = cfg.build === 'laser' ? cfg.laser.thickness : cfg.print.side;
  const steps: string[] = [];

  const cuts = design.sheets.filter((sh) => !sh.flip).length;
  const flips = design.sheets.length - cuts;
  const engraved = design.sheets.some((sh) => sh.placements.some((p) => p.art?.fill.length || p.art?.images.length));
  const scored = design.sheets.some((sh) => sh.placements.some((p) => p.art?.lines.length));
  if (cfg.build === 'laser') {
    steps.push(
      'Cut the fit test first (on the Cut sheets tab). Push the key into each slot: enter the label of the snuggest slot as the thickness. Try each plug in the hole with the same label: enter the snug one as the kerf. Then download the real files.',
      `Cut the ${cuts} sheet${cuts === 1 ? '' : 's'} (red lines cut${cfg.laser.labels || engraved ? ', blue engraves' : ''}${scored ? ', green scores' : ''}; engraving runs first, so parts are still held while it does).`,
    );
    if (flips) {
      steps.push(`Engrave the undersides: for each of the ${flips} flip sheet${flips > 1 ? 's' : ''}, cut its red jig outlines from scrap card or MDF, leave it in the laser, drop the matching cut parts in face down and run only the engraving.`);
    }
    if (design.flatParts.some((p) => p.name.includes(' of '))) {
      steps.push('Glue any dovetailed pieces together on a flat surface and let them cure before assembly.');
    }
    if (cfg.laser.corners === 'hinge') {
      steps.push('Bend the wrap panel round one side panel slowly, a little at a time, before fitting the tabs. A warm room or a light mist of water helps plywood flex.');
    }
    if (cfg.laser.corners === 'finger') {
      steps.push('Dry-fit the walls at their finger-jointed corners (floor to front and back), then glue them and check they are square.');
    }
    if (cfg.laser.joint === 'finger') {
      steps.push(
        "Glue the walls' edge fingers into the notches along one side panel. The edges sit flush, so clamp gently and wipe off squeeze-out.",
      );
    } else {
      steps.push(
        'Push the floor, front, back and top-cap tabs into one side panel.',
        cfg.laser.joint === 'tbolt'
          ? 'Drop an M3 nut into each T-slot and bolt through the side panel. Snug, not tight.'
          : 'Glue the tabs into the slots and check the case is square.',
      );
    }
  } else {
    if (design.tests.parts.length) {
      steps.push('Print the fit tests first (on the Print parts tab) and check the nuts, inserts and joints fit before printing the case.');
    }
    steps.push(
      `Print the ${design.solidParts.filter((p) => p.group !== 'rail').length} body sections in PETG or ASA: 4 walls, 25% infill, no supports. Each file is already oriented.`,
      'Push filament pins into any pin holes and join sections that meet front-to-back or top-to-bottom with glue.',
      {
        flange: 'Bolt sections together across the width through the internal flanges with M3 × 16 bolts and nuts.',
        inserts: 'Melt an M3 heat-set insert into each flange lug on the lower side of every seam, then screw the sections together across the width with M3 × 10 screws.',
        tongue: 'Glue the sections together across the width, tongue into groove, and clamp them on a flat surface.',
        finger: 'Glue the sections together across the width, fingers into notches, and clamp them on a flat surface.',
        pins: 'Glue filament pins into the holes round the walls of one section, then glue the next section onto them and clamp them on a flat surface.',
      }[cfg.print.joint === 'tongue' && cfg.print.wall < TONGUE_MIN_WALL ? 'flange' : cfg.print.joint],
    );
  }

  if (cfg.rail === 'printed') {
    steps.push(
      `Print ${rails} rails lying flat, module side up. Glue the segments' scarf joints together on a flat surface, module side down so the nut channel lines up.`,
      'Melt an M3 heat-set insert into both ends of every rail.',
      cfg.printedRailStyle === 'nuts' ? 'Slide enough M3 square nuts into each rail channel for your modules.' : 'Clear the pilot holes with an M3 tap or screw.',
    );
  } else {
    steps.push(stockRailsFit(cfg.widthClearance)
      ? `Fit ${rails} ${cfg.hp} HP ${RAILS[cfg.rail].label} (stock length, no cutting). Load the threaded strip or sliding nuts.`
      : `Cut ${rails} ${RAILS[cfg.rail].label} to ${W} mm with a fine-tooth saw and deburr the ends. Load the threaded strip or sliding nuts.`);
  }
  steps.push(
    `Screw the rails to the first side panel (${railEndScrew(cfg.rail, ts)} ${cfg.rail === 'printed' ? 'into the inserts' : 'into the rail ends'}).`,
    cfg.build === 'laser'
      ? `Fit the second side panel over the ${cfg.laser.joint === 'finger' ? 'fingers' : 'tabs'} and rail ends, then ${cfg.laser.joint === 'tbolt' ? 'bolt' : 'glue'} it.`
      : 'Screw the rails to the other end of the body.',
    'Check rail spacing with a blank panel or a module before tightening everything.',
  );
  const across = (a?: string) => (a === 'centre' ? 'in the middle' : `at the ${a ?? 'left'}`);
  if (cfg.psu.enabled) {
    const where = { floorBack: 'on the floor at the back', floorFront: 'on the floor at the front', backWall: 'against the back wall' }[cfg.psu.place ?? 'floorBack'];
    steps.push(`Fit the power supply ${where}, ${across(cfg.psu.align)}. Keep mains wiring enclosed, earthed and strain-relieved.`);
  }
  if (cfg.bus.kind !== 'none') {
    const where = cfg.bus.kind === 'perRow'
      ? (cfg.bus.place === 'behind' ? 'behind each row, on brackets parallel to the panels' : 'on the floor under each row')
      : (cfg.bus.place === 'backWall' ? 'on the back wall' : 'on the floor');
    steps.push(`Mount the bus board${cfg.bus.kind === 'perRow' && cfg.rows.length > 1 ? 's' : ''} ${where} on M3 standoffs, ${across(cfg.bus.align)}, and run the ribbon cables before fitting modules.`);
  }
  const fitted = cfg.cutouts.filter((c) => CONNECTORS[c.type].bom);
  if (fitted.length) {
    const what = [...new Set(fitted.map((c) => connectorName(c.type)))].join(', ');
    const where = [...new Set(fitted.map((c) => (c.place === 'back' ? 'back wall' : `${c.place} side panel`)))].join(' and ');
    const mains = fitted.some((c) => c.type === 'iec' || c.type === 'iecSwitch');
    steps.push(`Fit the ${what} in the ${where}.${mains ? ' Mains wiring must be enclosed, earthed and strain-relieved.' : ''}`);
  }
  if (cfg.lid.enabled) {
    steps.push(cfg.build === 'laser' ? 'Assemble the lid the same way as the case.' : 'Assemble the lid sections the same way as the body.');
    steps.push('Fit latches so the lid closes onto the side panels.');
  }
  steps.push('Stick rubber feet under the floor, then mount your modules with M3 × 6 screws.');
  return steps;
}
