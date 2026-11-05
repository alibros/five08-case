// How parts look in the 3D view: finishes picked from the preview colour, a
// procedural plywood grain, and box-projected UVs. Preview only; the cut and
// print geometry never sees any of this.
import * as THREE from 'three';
import type { PreviewItem } from '../geometry/build';
import { materialLook, RAILS_PAINT, swatchOf, type Swatch } from '../model/colours';
import type { CaseConfig } from '../model/config';
import type { MaterialLook } from '../model/specs';

export type Finish = 'wood' | 'metal' | 'anodised' | 'plastic' | 'ghost';

const WOOD = new Set(['#c9a27a', '#d9b58f', '#e4c39e']);
const METAL = new Set(['#b8bcc4', '#c3c7ce']);

export function finishOf(item: PreviewItem): Finish {
  if (item.opacity < 1) return 'ghost';
  if (item.finish) return item.finish;
  if (WOOD.has(item.color)) return 'wood';
  if (METAL.has(item.color)) return 'metal';
  if (item.color === '#25272d') return 'anodised';
  return 'plastic';
}

/** Material settings per finish (the wood also gets the grain map). */
export const FINISH: Record<Finish, { roughness: number; metalness: number; envMapIntensity?: number }> = {
  wood: { roughness: 0.72, metalness: 0 },
  metal: { roughness: 0.32, metalness: 1, envMapIntensity: 1.2 },
  anodised: { roughness: 0.42, metalness: 0.55 },
  plastic: { roughness: 0.55, metalness: 0 },
  ghost: { roughness: 1, metalness: 0 },
};

/** How a panel looks: its faces, and the cut edges. */
export interface LookSpec {
  /** Face colour; natural plywood keeps the part's own shade so sides and walls differ a little. */
  face: string;
  /** Natural plywood: use the part's own shade rather than `face`. */
  ownShade?: boolean;
  /** Close shades for parts on the cut sheets. */
  shades: string[];
  /** Cut edges: scorched for wood, polished for acrylic, painted over for paint. */
  edge: string;
  /** Fluorescent acrylic: the edges glow in this colour. */
  edgeGlow?: string;
  /** Outline drawn round the panel. */
  line: string;
  lineOpacity: number;
  roughness: number;
  envMapIntensity?: number;
  /** Below 1 for see-through acrylic. */
  opacity: number;
  edgeOpacity: number;
  texture: 'grain' | 'fibre' | null;
}

/** A colour moved towards white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(amount > 0 ? '#ffffff' : '#000000'), Math.abs(amount));
  return `#${c.getHexString()}`;
}

const PLYWOOD: LookSpec = {
  face: '#d9b58f', ownShade: true, shades: ['#e9c39b', '#d7b48a', '#efd2b0', '#cfa77c', '#f3dcc0', '#dcb894'],
  edge: '#6b4a2f', line: '#3b2a18', lineOpacity: 0.55, roughness: 0.72, opacity: 1, edgeOpacity: 1, texture: 'grain',
};
const MDF: LookSpec = {
  face: '#b4936c', shades: ['#b08f69', '#a3835d', '#b99a74', '#9d7e5a'],
  edge: '#3f2c1e', line: '#2a1d13', lineOpacity: 0.6, roughness: 0.9, opacity: 1, edgeOpacity: 1, texture: 'fibre',
};

/** What a painted part looks like in this design: its material and its colour. */
export function partLook(cfg: CaseConfig, paint: string): LookSpec {
  const material = paint === RAILS_PAINT || cfg.build === 'print' ? 'print' : materialLook(cfg);
  // Equal looks are the same object, so a part only redraws when its own colour changes.
  const look = lookFor(material, swatchOf(cfg, paint));
  const key = JSON.stringify(look);
  if (!interned.has(key)) interned.set(key, look);
  return interned.get(key)!;
}
const interned = new Map<string, LookSpec>();

/** What a part looks like, from what it's made of and its colour. */
export function lookFor(material: MaterialLook | 'print', sw: Swatch): LookSpec {
  const shades = [sw.hex, shade(sw.hex, 0.07), shade(sw.hex, -0.06)];
  if (material === 'print') {
    return { face: sw.hex, shades, edge: sw.hex, line: shade(sw.hex, -0.55), lineOpacity: 0.5, roughness: 0.5, opacity: 1, edgeOpacity: 1, texture: null };
  }
  if (material === 'acrylic') {
    const see = (sw.opacity ?? 1) < 1;
    return {
      face: sw.hex, shades, opacity: sw.opacity ?? 1, roughness: sw.frosted ? 0.55 : 0.05, envMapIntensity: 1.5, texture: null,
      // Through a see-through sheet the cut edge reads as a bright line of the tint.
      edge: see ? shade(sw.hex, sw.glow ? 0 : -0.25) : shade(sw.hex, 0.06), edgeOpacity: see ? 0.9 : 1, edgeGlow: sw.glow ? sw.hex : undefined,
      line: see ? shade(sw.hex, -0.45) : shade(sw.hex, -0.6), lineOpacity: see ? 0.7 : 0.6,
    };
  }
  const base = material === 'mdf' ? MDF : PLYWOOD;
  if (sw.natural) return base;
  if (sw.finish === 'stain') {
    // Stain darkens the wood but keeps its grain, and the scorched edges stay darker still.
    return { ...base, ownShade: false, face: sw.hex, shades, edge: shade(sw.hex, -0.55), line: shade(sw.hex, -0.7), roughness: 0.6 };
  }
  // Paint covers faces and edges alike; a little fibre shows through.
  return { ...base, ownShade: false, face: sw.hex, shades, edge: sw.hex, line: shade(sw.hex, -0.5), lineOpacity: 0.5, roughness: 0.55, texture: 'fibre' };
}

/** One grain tile covers this many millimetres. */
const GRAIN_MM = 260;

/**
 * Plywood face grain: soft bands that drift across the tile, plus a little
 * pore noise. Grey around white, so the part colour still sets the tone.
 * Integer frequencies keep it tileable in both directions.
 */
let grain: THREE.CanvasTexture | null = null;
export function woodGrain(): THREE.CanvasTexture {
  if (grain) return grain;
  const N = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bands = Array.from({ length: 6 }, (_, i) => ({ f: [6, 11, 19, 31, 47, 73][i], a: [0.5, 0.35, 0.3, 0.2, 0.14, 0.1][i], p: rand() * Math.PI * 2 }));
  const wobble = Array.from({ length: 3 }, (_, i) => ({ f: [1, 2, 4][i], a: [5, 2.5, 1][i], p: rand() * Math.PI * 2 }));
  const tau = (Math.PI * 2) / N;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let t = y;
      for (const w of wobble) t += w.a * Math.sin(w.f * x * tau + w.p);
      let v = 0;
      for (const b of bands) v += b.a * Math.sin(b.f * t * tau + b.p);
      // Sharpen into thin late-wood lines, then keep the whole range subtle.
      const line = Math.pow(Math.abs(Math.sin(v * 2.2)), 6);
      const shade = 0.95 + 0.03 * v / 1.6 - 0.045 * line + (rand() - 0.5) * 0.02;
      const c = Math.max(0, Math.min(255, Math.round(shade * 255)));
      const k = (y * N + x) * 4;
      img.data[k] = c;
      img.data[k + 1] = Math.round(c * 0.985);
      img.data[k + 2] = Math.round(c * 0.96);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  grain = new THREE.CanvasTexture(canvas);
  grain.colorSpace = THREE.SRGBColorSpace;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.anisotropy = 8;
  return grain;
}

/** MDF: no grain, just a fine fibrous speckle. Grey around white, like the grain. */
let fibre: THREE.CanvasTexture | null = null;
export function mdfFibre(): THREE.CanvasTexture {
  if (fibre) return fibre;
  const N = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < N * N; k++) {
    const c = Math.round(255 * (0.955 + (rand() - 0.5) * 0.07 - (rand() < 0.02 ? 0.06 : 0)));
    img.data.set([c, c, Math.round(c * 0.98), 255], k * 4);
  }
  ctx.putImageData(img, 0, 0);
  fibre = new THREE.CanvasTexture(canvas);
  fibre.colorSpace = THREE.SRGBColorSpace;
  fibre.wrapS = fibre.wrapT = THREE.RepeatWrapping;
  fibre.repeat.set(4, 4);
  return fibre;
}

/**
 * The cut edge of a plywood sheet: its plies (3 in thin sheet, 5 or 7 in thicker) with darker glue
 * lines between them, mapped once across the thickness. The edge colour adds the laser's scorch.
 */
const plyEdges = new Map<number, THREE.CanvasTexture>();
export function plyEdge(thickness: number): THREE.CanvasTexture {
  const plies = thickness <= 4.5 ? 3 : thickness <= 7.5 ? 5 : 7;
  const hit = plyEdges.get(plies);
  if (hit) return hit;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < H; y++) {
    const at = (y + 0.5) / H * plies;
    const ply = Math.floor(at);
    const glue = Math.abs(at - Math.round(at)) < 0.06 && Math.round(at) > 0 && Math.round(at) < plies;
    // Cross-grain plies show end grain and read a little darker.
    const v = glue ? 0.55 : ply % 2 ? 0.86 : 1;
    const c = Math.round(255 * v);
    ctx.fillStyle = `rgb(${c},${c},${c})`;
    ctx.fillRect(0, y, 4, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  plyEdges.set(plies, tex);
  return tex;
}

/**
 * A flat sheet part (thickness along local z): faces first, then the cut edges, as two groups so
 * each gets its own material. Faces carry the grain; edges map the thickness once, for the plies.
 */
function splitSheet(g: THREE.BufferGeometry, t: number) {
  const p = g.attributes.position.array;
  const n = g.attributes.normal.array;
  const tris = p.length / 9;
  const faces: number[] = [];
  const edges: number[] = [];
  for (let k = 0; k < tris; k++) (Math.abs(n[k * 9 + 2]) > 0.5 ? faces : edges).push(k);
  const P = new Float32Array(p.length);
  const Nn = new Float32Array(p.length);
  const uv = new Float32Array(tris * 6);
  [...faces, ...edges].forEach((k, j) => {
    for (let v = 0; v < 3; v++) {
      const src = k * 9 + v * 3;
      const dst = j * 9 + v * 3;
      for (let a = 0; a < 3; a++) {
        P[dst + a] = p[src + a];
        Nn[dst + a] = n[src + a];
      }
      const u = j * 6 + v * 2;
      if (j < faces.length) {
        uv[u] = P[dst] / GRAIN_MM;
        uv[u + 1] = P[dst + 1] / GRAIN_MM;
      } else {
        uv[u] = (Math.abs(Nn[dst]) > Math.abs(Nn[dst + 1]) ? P[dst + 1] : P[dst]) / GRAIN_MM;
        uv[u + 1] = Math.min(1, Math.max(0, P[dst + 2] / t));
      }
    }
  });
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.clearGroups();
  g.addGroup(0, faces.length * 3, 0);
  g.addGroup(faces.length * 3, edges.length * 3, 1);
}

/**
 * Turns a preview mesh into flat-shaded geometry: a sheet part split into faces and edges, or
 * box-projected UVs for the grain.
 */
export function toGeometry(item: PreviewItem, withUv: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(item.mesh.positions, 3));
  g.setIndex(new THREE.BufferAttribute(item.mesh.indices, 1));
  // Flat shading: split shared vertices so sharp panel edges stay sharp.
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  if (item.paint && item.sheet) splitSheet(flat, item.sheet);
  else if (withUv) {
    const p = flat.attributes.position.array;
    const n = flat.attributes.normal.array;
    const uv = new Float32Array((p.length / 3) * 2);
    for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
      const ax = Math.abs(n[i]), ay = Math.abs(n[i + 1]), az = Math.abs(n[i + 2]);
      // Project onto the plane the face is most nearly parallel to; grain runs along the first axis.
      const [u, v] = az >= ax && az >= ay ? [p[i], p[i + 1]] : ax >= ay ? [p[i + 2], p[i + 1]] : [p[i], p[i + 2]];
      uv[j] = u / GRAIN_MM;
      uv[j + 1] = v / GRAIN_MM;
    }
    flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  return flat;
}
