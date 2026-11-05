import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { V2 } from './vec';

let wasm: ManifoldToplevel | null = null;

/** Registers the loaded WASM module (see loadManifold.ts for the browser loader). */
export function setManifold(m: ManifoldToplevel) {
  m.setup();
  m.setCircularSegments(48);
  wasm = m;
}

export function mf(): ManifoldToplevel {
  if (!wasm) throw new Error('Manifold not loaded');
  return wasm;
}

/**
 * Manifold objects live in WASM memory and must be freed. A Scope collects
 * everything created during one build and frees it in one go.
 */
export class Scope {
  private items = new Set<{ delete(): void }>();
  keep<T extends CrossSection | Manifold>(x: T): T {
    this.items.add(x);
    return x;
  }
  dispose() {
    for (const x of this.items) x.delete();
    this.items.clear();
  }
}

export function polygon(s: Scope, contours: V2[] | V2[][]): CrossSection {
  const list = (Array.isArray(contours[0]?.[0]) ? contours : [contours]) as V2[][];
  return s.keep(new (mf().CrossSection)(list, 'NonZero'));
}

export function circle(s: Scope, c: V2, d: number): CrossSection {
  return s.keep(s.keep(mf().CrossSection.circle(d / 2)).translate(c));
}

export function rect(s: Scope, x0: number, y0: number, x1: number, y1: number): CrossSection {
  return polygon(s, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
}

export function union(s: Scope, items: CrossSection[]): CrossSection {
  if (items.length === 0) return s.keep(new (mf().CrossSection)([]));
  return s.keep(mf().CrossSection.union(items));
}

export function unionSolids(s: Scope, items: Manifold[]): Manifold {
  return s.keep(mf().Manifold.union(items));
}

export function contours(cs: CrossSection): V2[][] {
  return cs.toPolygons() as V2[][];
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
}

export function meshData(m: Manifold): MeshData {
  const mesh = m.getMesh();
  const n = mesh.numProp;
  const positions = new Float32Array((mesh.vertProperties.length / n) * 3);
  for (let i = 0, j = 0; i < mesh.vertProperties.length; i += n, j += 3) {
    positions[j] = mesh.vertProperties[i];
    positions[j + 1] = mesh.vertProperties[i + 1];
    positions[j + 2] = mesh.vertProperties[i + 2];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}
