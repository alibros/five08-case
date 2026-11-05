// One large vintage Persian-style rug, the kind found in many studios: faded madder-red field,
// navy borders, a central medallion and corner pieces, worn patches and fringed ends. The pattern
// is drawn in code; the wool weave's relief and roughness are a Poly Haven texture (CC0).
import { useTexture } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

const WEAVE = {
  normalMap: `${import.meta.env.BASE_URL}scene/poly_wool_herringbone_nor_gl_1k.jpg`,
  roughnessMap: `${import.meta.env.BASE_URL}scene/poly_wool_herringbone_rough_1k.jpg`,
};

const RED = '#8a3a2c';
const NAVY = '#22304a';
const IVORY = '#d8cab0';
const OCHRE = '#b4843f';
const RUST = '#a65a35';

/** A small seeded random generator, so the rug comes out the same every time. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A small eight-petalled rosette, the rug's repeating motif. */
function rosette(g: CanvasRenderingContext2D, x: number, y: number, r: number, petal: string, eye: string) {
  g.fillStyle = petal;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.42, r * 0.2, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = eye;
  g.beginPath();
  g.arc(x, y, r * 0.28, 0, Math.PI * 2);
  g.fill();
}

/** A stepped, many-lobed medallion: concentric diamonds with rosettes, centred on (x, y). */
function medallion(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  const layers: [number, string][] = [[1, NAVY], [0.86, IVORY], [0.8, RUST], [0.62, NAVY], [0.5, OCHRE], [0.4, RED], [0.22, IVORY]];
  for (const [k, c] of layers) {
    g.fillStyle = c;
    g.beginPath();
    const n = 16;
    for (let i = 0; i <= n * 2; i++) {
      // A diamond with scalloped edges.
      const a = (i / (n * 2)) * Math.PI * 2;
      const scallop = 1 + 0.07 * Math.cos(a * n);
      const dx = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 1.6;
      const dy = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 1.6;
      g.lineTo(x + dx * rx * k * scallop, y + dy * ry * k * scallop);
    }
    g.fill();
  }
  rosette(g, x, y, rx * 0.14, RED, OCHRE);
}

/** Draws the rug, w × h px, the long side vertical. */
function drawRug(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const rnd = random(17);
  // The borders, outside in: a navy band of rosettes between thin guard stripes.
  const bands: [number, string][] = [[0, IVORY], [0.012, NAVY], [0.075, OCHRE], [0.082, IVORY], [0.09, RED]];
  for (const [k, col] of bands) {
    const m = k * w;
    g.fillStyle = col;
    g.fillRect(m, m, w - 2 * m, h - 2 * m);
  }
  const bandMid = 0.044 * w;
  const step = w * 0.05;
  for (let x = bandMid + step; x < w - bandMid; x += step) {
    rosette(g, x, bandMid, step * 0.3, OCHRE, RUST);
    rosette(g, x, h - bandMid, step * 0.3, OCHRE, RUST);
  }
  for (let y = bandMid + step; y < h - bandMid; y += step) {
    rosette(g, bandMid, y, step * 0.3, OCHRE, RUST);
    rosette(g, w - bandMid, y, step * 0.3, OCHRE, RUST);
  }
  // The field: a quiet lattice of small navy and ochre motifs.
  const f0 = 0.1 * w;
  for (let y = f0 + 30; y < h - f0; y += 56) {
    for (let x = f0 + 30 + ((y / 56) % 2) * 28; x < w - f0; x += 56) {
      g.fillStyle = rnd() < 0.5 ? NAVY : OCHRE;
      g.globalAlpha = 0.55;
      g.beginPath();
      g.moveTo(x, y - 9);
      g.lineTo(x + 7, y);
      g.lineTo(x, y + 9);
      g.lineTo(x - 7, y);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  // Corner pieces, and the central medallion.
  const corner = w * 0.2;
  for (const [cx, cy] of [[f0, f0], [w - f0, f0], [f0, h - f0], [w - f0, h - f0]]) {
    g.save();
    g.beginPath();
    g.rect(f0, f0, w - 2 * f0, h - 2 * f0);
    g.clip();
    medallion(g, cx, cy, corner, corner * 0.9);
    g.restore();
  }
  medallion(g, w / 2, h / 2, w * 0.27, h * 0.2);
  // Age: soft faded patches where feet go, and a fine speckle of fibre.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 40 + rnd() * 160;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(235,222,200,0.16)');
    grad.addColorStop(1, 'rgba(235,222,200,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 18;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The fringe's tassels: cream threads, transparent between them. */
function drawFringe() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 32;
  const g = c.getContext('2d')!;
  const rnd = random(23);
  for (let x = 2; x < 512; x += 5) {
    g.strokeStyle = `rgba(222,210,188,${0.85 + rnd() * 0.15})`;
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (rnd() - 0.5) * 6, 26 + rnd() * 6);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The rug, w × d mm (d the long side, along z), lying on the floor at y, centred on (x, z). */
export default function PersianRug({ w, d, x, y, z }: { w: number; d: number; x: number; y: number; z: number }) {
  const weave = useTexture(WEAVE);
  const { top, edge, fringe } = useMemo(() => {
    const tiled = (t: THREE.Texture) => {
      const c = t.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      // One repeat of the weave per 120 mm.
      c.repeat.set(w / 120, d / 120);
      c.needsUpdate = true;
      return c;
    };
    return {
      top: new THREE.MeshStandardMaterial({
        map: drawRug(1024, Math.round((1024 * d) / w)),
        normalMap: tiled(weave.normalMap),
        roughnessMap: tiled(weave.roughnessMap),
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 1,
        envMapIntensity: 0.6,
      }),
      edge: new THREE.MeshStandardMaterial({ color: IVORY, roughness: 1 }),
      fringe: new THREE.MeshStandardMaterial({ map: drawFringe(), alphaTest: 0.4, roughness: 1, side: THREE.DoubleSide }),
    };
  }, [weave, w, d]);
  useEffect(() => () => {
    for (const m of [top, edge, fringe]) {
      m.map?.dispose();
      m.normalMap?.dispose();
      m.roughnessMap?.dispose();
      m.dispose();
    }
  }, [top, edge, fringe]);
  const thick = 7;
  return (
    <group position={[x, y, z]}>
      {/* Box faces: +x, −x, +y (the pile), −y, +z, −z. */}
      <mesh position={[0, thick / 2, 0]} material={[edge, edge, top, edge, edge, edge]} receiveShadow>
        <boxGeometry args={[w, thick, d]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={fringe} position={[0, 1.5, s * (d / 2 + 30)]} rotation={[-Math.PI / 2, 0, s < 0 ? Math.PI : 0]} receiveShadow>
          <planeGeometry args={[w - 20, 60]} />
        </mesh>
      ))}
    </group>
  );
}
