// Exploded view, staged in the order you would take a case apart:
// 0 lift the lid off, 1 pull the modules out, 2 slide the side panels off, 3 move the walls away.
// Each stage finishes before the next has gone far enough to cause a clash.

export type Vec3 = [number, number, number];

export interface ExplodeMove {
  /** Direction and size, in units of EXPLODE_MM. */
  dir: Vec3;
  stage: 0 | 1 | 2 | 3;
}

export const EXPLODE_MM = 70;

/** Slider ranges for each stage (they overlap a little so the motion flows). */
const STAGES: [number, number][] = [[0, 0.25], [0.2, 0.5], [0.45, 0.75], [0.7, 1]];

const ramp = (e: number, [a, b]: [number, number]) => Math.min(1, Math.max(0, (e - a) / (b - a)));

export function explodeOffset(moves: ExplodeMove[], e: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (const m of moves) {
    const k = ramp(e, STAGES[m.stage]) * EXPLODE_MM;
    out[0] += m.dir[0] * k;
    out[1] += m.dir[1] * k;
    out[2] += m.dir[2] * k;
  }
  return out;
}
