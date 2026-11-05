// Electronic-music gear round the desk, at real size (mm), made from shapes in code: a pair of 3-way
// midfield monitors on floor stands, two synths on a two-tier X-stand, a rack of outboard gear with a drum machine on top, and a pegboard of patch cables.
// Repeated parts (keys, knobs, buttons, jacks) are instanced and the cables merged, so all this
// costs a few dozen draw calls.
import type { ThreeElements } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

/** Many copies of one shape: at positions, optionally scaled and coloured one by one. */
function Many({ geometry, material, at, scale, colours }: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  at: V3[];
  scale?: V3[];
  colours?: string[];
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    at.forEach((p, i) => {
      m.makeScale(...(scale?.[i] ?? [1, 1, 1])).setPosition(...p);
      ref.current!.setMatrixAt(i, m);
      if (colours) ref.current!.setColorAt(i, c.set(colours[i]));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [at, scale, colours]);
  return <instancedMesh ref={ref} args={[geometry, material, at.length]} castShadow receiveShadow />;
}

/** Shared shapes and finishes, made once. */
function useKit() {
  const kit = useMemo(() => ({
    knob: new THREE.CylinderGeometry(1, 1.08, 1, 20),
    box: new THREE.BoxGeometry(1, 1, 1),
    disc: new THREE.CircleGeometry(1, 20),
    black: new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.45 }),
    cream: new THREE.MeshStandardMaterial({ color: '#e9e2d0', roughness: 0.5 }),
    white: new THREE.MeshStandardMaterial({ color: '#f4f3ef', roughness: 0.35 }),
    tinted: new THREE.MeshStandardMaterial({ roughness: 0.45 }),
    hole: new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.7 }),
  }), []);
  useEffect(() => () => {
    for (const v of Object.values(kit)) v.dispose();
  }, [kit]);
  return kit;
}

/** A backlit VU meter face: a warm card with its scale, the red zone and a needle. */
function vuFace() {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3dca6';
  g.fillRect(0, 0, 160, 96);
  g.strokeStyle = '#2a2016';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(80, 110, 78, Math.PI * 1.22, Math.PI * 1.78);
  g.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (1.22 + (0.56 * i) / 10);
    g.strokeStyle = i > 7 ? '#c0281c' : '#2a2016';
    g.beginPath();
    g.moveTo(80 + Math.cos(a) * 78, 110 + Math.sin(a) * 78);
    g.lineTo(80 + Math.cos(a) * 66, 110 + Math.sin(a) * 66);
    g.stroke();
  }
  g.strokeStyle = '#c0281c';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(80, 110, 74, Math.PI * 1.65, Math.PI * 1.78);
  g.stroke();
  g.strokeStyle = '#111';
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(80, 104);
  g.lineTo(80 + Math.cos(Math.PI * 1.45) * 84, 110 + Math.sin(Math.PI * 1.45) * 84);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A lit thing, brighter than white so the glow pass picks it up. */
function glow(r: number, g: number, b: number) {
  // Scaled so the brightest channel clears the glow pass's threshold whatever the hue.
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b).multiplyScalar(1.8), toneMapped: false });
}

interface SynthLook {
  /** 61 or 49 keys. */
  keys: 61 | 49;
  /** The panel and the keybed. */
  body: string;
  keybed: string;
  /** End cheeks: walnut, or plastic ends. */
  cheeks: string;
  knob: string;
  /** Coloured caps on some knobs. */
  caps?: string;
  /** A lit screen. */
  screen?: boolean;
}

/** How long a synth with this many keys is, mm. */
const synthLength = (keys: 61 | 49) => (keys === 61 ? 36 : 29) * 22.5 + 190;

/**
 * A keyboard synthesizer (61 or 49 keys) with end cheeks, rows of knobs, perhaps a screen, and
 * pitch and mod wheels, standing on y = 0 with its keys towards +z.
 */
function Synth({ keys, body, keybed, cheeks, knob, caps, screen }: SynthLook) {
  const kit = useKit();
  const L = synthLength(keys);
  const [H, D] = [95, 330];
  const keyZ = D / 2 - 75;
  const whitesN = keys === 61 ? 36 : 29;
  const { whites, blacks, knobs, capped } = useMemo(() => {
    const ww = 22.5;
    const x0 = -(whitesN * ww) / 2 + ww / 2 + 55;
    const whites: V3[] = Array.from({ length: whitesN }, (_, i) => [x0 + i * ww, 36 + 9, keyZ]);
    const blacks: V3[] = [];
    for (let i = 0; i < whitesN - 1; i++) if ([0, 1, 3, 4, 5].includes(i % 7)) blacks.push([x0 + (i + 0.5) * ww, 36 + 18 + 6, keyZ - 25]);
    const knobs: V3[] = [];
    const capped: V3[] = [];
    const across = Math.floor((L - 300) / 62);
    for (let row = 0; row < 3; row++) for (let k = 0; k < across; k++) {
      const at: V3 = [-L / 2 + 240 + k * 62, H + 7, -D / 2 + 40 + row * 42];
      if (caps && (k + row) % 4 === 0) capped.push([at[0], H + 14.6, at[2]]);
      knobs.push(at);
    }
    return { whites, blacks, knobs, capped };
  }, [keyZ, H, D, L, whitesN, caps]);
  const mats = useMemo(() => ({
    knob: new THREE.MeshStandardMaterial({ color: knob, roughness: 0.45 }),
    cap: new THREE.MeshStandardMaterial({ color: caps ?? '#000', roughness: 0.5 }),
    screen: glow(0.35, 1.6, 1.9),
  }), [knob, caps]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  return (
    <group>
      {/* The body: a tall panel behind, a low keybed in front. */}
      <mesh position={[0, H / 2, -D / 2 + (D - 160) / 2]} castShadow receiveShadow scale={[L - 40, H, D - 160]} geometry={kit.box}>
        <meshStandardMaterial color={body} roughness={0.4} metalness={0.3} />
      </mesh>
      <mesh position={[0, 18, D / 2 - 80]} castShadow receiveShadow scale={[L - 40, 36, 160]} geometry={kit.box}>
        <meshStandardMaterial color={keybed} roughness={0.5} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (L / 2 - 10), 60, 0]} scale={[20, 120, D]} geometry={kit.box} castShadow receiveShadow>
          <meshStandardMaterial color={cheeks} roughness={0.55} />
        </mesh>
      ))}
      <Many geometry={kit.box} material={kit.white} at={whites} scale={whites.map(() => [21.5, 18, 150] as V3)} />
      <Many geometry={kit.box} material={kit.black} at={blacks} scale={blacks.map(() => [12, 12, 95] as V3)} />
      <Many geometry={kit.knob} material={mats.knob} at={knobs} scale={knobs.map(() => [10, 14, 10] as V3)} />
      {capped.length > 0 && <Many geometry={kit.knob} material={mats.cap} at={capped} scale={capped.map(() => [8, 1.4, 8] as V3)} />}
      {screen && (
        <mesh position={[-L / 2 + 140, H + 0.5, -D / 2 + 80]} rotation={[-Math.PI / 2, 0, 0]} material={mats.screen}>
          <planeGeometry args={[110, 38]} />
        </mesh>
      )}
      {/* Pitch and mod wheels, left of the keys. */}
      {[-L / 2 + 50, -L / 2 + 82].map((x) => (
        <mesh key={x} position={[x, 44, keyZ - 10]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[30, 30, 16, 32]} />
          <meshStandardMaterial color="#1a1a1a" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** A straight tube between two points, `w` square. */
function Tube({ from, to, w, material }: { from: V3; to: V3; w: number; material: THREE.Material }) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return (
    <mesh position={mid} quaternion={q} material={material} castShadow receiveShadow>
      <boxGeometry args={[w, a.distanceTo(b), w]} />
    </mesh>
  );
}

/**
 * Two synths on a double-braced X-stand with a second tier, set beside the desk, keys facing +z.
 * Seen from the front the legs make an X (each leg a pair of tubes, front and back, bolted through
 * where they cross); arms run front to back across the top of the X to carry the lower keyboard,
 * and two posts rising from the arms' back ends carry the upper one, set back and tilted.
 */
export function KeyboardRig(props: ThreeElements['group']) {
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.45, metalness: 0.7 }), []);
  const rubber = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0c0c0c', roughness: 0.9 }), []);
  useEffect(() => () => {
    steel.dispose();
    rubber.dispose();
  }, [steel, rubber]);
  const top = 720;
  const S = 320;
  const upper = 330;
  const lower: SynthLook = { keys: 61, body: '#2a2b2e', keybed: '#1d1e20', cheeks: '#5a3a22', knob: '#141416', screen: true };
  const second: SynthLook = { keys: 49, body: '#d9d5cb', keybed: '#262626', cheeks: '#1a1a1a', knob: '#1b1b1d', caps: '#e2622b' };
  return (
    <group {...props}>
      {/* The X: four tubes, a pair at the front and a pair at the back. */}
      {[-48, 48].flatMap((z) => [-1, 1].map((sx) => (
        <Tube key={`${z}${sx}`} from={[sx * S, 14, z]} to={[-sx * S, top - 14, z]} w={28} material={steel} />
      )))}
      <mesh position={[0, top / 2, 0]} rotation={[Math.PI / 2, 0, 0]} material={steel}>
        <cylinderGeometry args={[16, 16, 130, 20]} />
      </mesh>
      {/* Feet and arms, running front to back, with rubber caps. */}
      {[-1, 1].flatMap((sx) => [
        <mesh key={`foot${sx}`} position={[sx * S, 14, 0]} material={steel} castShadow><boxGeometry args={[34, 28, 400]} /></mesh>,
        <mesh key={`arm${sx}`} position={[sx * S, top, -20]} material={steel} castShadow><boxGeometry args={[34, 24, 440]} /></mesh>,
        ...[-1, 1].map((sz) => (
          <mesh key={`cap${sx}${sz}`} position={[sx * S, 14, sz * 210]} material={rubber}><boxGeometry args={[38, 30, 24]} /></mesh>
        )),
        <mesh key={`pad${sx}`} position={[sx * S, top + 14, 40]} material={rubber}><boxGeometry args={[36, 4, 300]} /></mesh>,
        // The second tier: a post up from the back of each arm, and an arm across its top.
        <Tube key={`post${sx}`} from={[sx * S, top, -225]} to={[sx * S, top + upper, -260]} w={26} material={steel} />,
        <mesh key={`arm2${sx}`} position={[sx * S, top + upper, -230]} rotation={[0.2, 0, 0]} material={steel} castShadow><boxGeometry args={[32, 22, 360]} /></mesh>,
      ])}
      <group position={[0, top + 16, 40]}>
        <Synth {...lower} />
      </group>
      <group position={[0, top + upper + 12, -225]} rotation={[0.2, 0, 0]}>
        <Synth {...second} />
      </group>
    </group>
  );
}

/** A drum machine (400 × 52 × 260): sixteen lit step keys, faders and knobs. Its front is +z. */
export function DrumMachine() {
  const kit = useKit();
  const { steps, stepColours, faders, caps, knobs } = useMemo(() => {
    const groups = ['#d8402f', '#e8862e', '#e8c547', '#eeeeea'];
    const steps: V3[] = Array.from({ length: 16 }, (_, i) => [-175 + i * 23.3, 54, 95]);
    const stepColours = steps.map((_, i) => groups[Math.floor(i / 4)]);
    const faders: V3[] = Array.from({ length: 11 }, (_, i) => [-160 + i * 32, 52.5, 30]);
    const caps: V3[] = faders.map(([x], i) => [x, 60, 30 + (((i * 37) % 11) - 5) * 4]);
    const knobs: V3[] = [];
    for (let row = 0; row < 2; row++) for (let k = 0; k < 11; k++) knobs.push([-160 + k * 32, 59, -50 - row * 34]);
    return { steps, stepColours, faders, caps, knobs };
  }, []);
  const lit = useMemo(() => glow(3, 0.7, 0.35), []);
  useEffect(() => () => lit.dispose(), [lit]);
  return (
    <group>
      <mesh position={[0, 26, 0]} castShadow receiveShadow scale={[400, 52, 260]} geometry={kit.box}>
        <meshStandardMaterial color="#26272a" roughness={0.45} metalness={0.25} />
      </mesh>
      <Many geometry={kit.box} material={kit.tinted} at={steps} scale={steps.map(() => [19, 5, 22] as V3)} colours={stepColours} />
      {/* The playing step, lit. */}
      <mesh position={[-175 + 5 * 23.3, 56.8, 95 - 11.2]} material={lit} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[19, 4]} />
      </mesh>
      <Many geometry={kit.box} material={kit.hole} at={faders} scale={faders.map(() => [4, 1, 60] as V3)} />
      <Many geometry={kit.box} material={kit.cream} at={caps} scale={caps.map(() => [12, 12, 8] as V3)} />
      <Many geometry={kit.knob} material={kit.black} at={knobs} scale={knobs.map(() => [8, 12, 8] as V3)} />
    </group>
  );
}

/**
 * A 10U rack on casters (540 × 590 × 450) full of outboard gear (preamp with lit VU meters, power
 * conditioner, effects unit, patchbay, compressor), with the drum machine on top. Its front is +z.
 */
export function GearRack(props: ThreeElements['group']) {
  const kit = useKit();
  const U = 44.45;
  const [W, D] = [540, 450];
  const base = 70;
  const H = base + 10 * U + 20;
  const front = D / 2 - 30;
  const parts = useMemo(() => {
    const face = vuFace();
    const meter = new THREE.MeshBasicMaterial({ map: face, color: new THREE.Color(1.5, 1.4, 1.2), toneMapped: false });
    const amber = glow(2.8, 1.3, 0.2);
    const blue = glow(0.4, 1.3, 2.6);
    const red = glow(3, 0.3, 0.2);
    // Units from the top down: [height in U, panel colour].
    const units: [number, string][] = [[2, '#2b2d31'], [1, '#141416'], [2, '#a9abad'], [1, '#141416'], [2, '#3c4a5c'], [2, '#1c1c1e']];
    return { face, meter, amber, blue, red, units };
  }, []);
  useEffect(() => () => {
    parts.face.dispose();
    for (const m of [parts.meter, parts.amber, parts.blue, parts.red]) m.dispose();
  }, [parts]);
  // Where each unit's panel sits, top down.
  const panels = parts.units.map(([u, colour], i) => {
    const h = u * U;
    const above = parts.units.slice(0, i).reduce((sum, [n]) => sum + n * U, 0);
    return { y: base + 10 * U - above - h / 2, h, colour };
  });
  const [pre, power, fx, patch, comp] = panels;
  const big: V3[] = [-150, -90, 40, 100].map((x) => [x, pre.y, front + 8]);
  const fxKnobs: V3[] = [-40, 10, 60, 110, 160, 210].map((x) => [x, fx.y - 6, front + 7]);
  const compKnobs: V3[] = [-20, 40, 100, 160, 220].map((x) => [x, comp.y, front + 7]);
  const jacks: V3[] = [];
  for (let r = 0; r < 2; r++) for (let j = 0; j < 24; j++) jacks.push([-218 + j * 19, patch.y + (r ? -10 : 10), front + 4.2]);
  const sideMat = <meshStandardMaterial color="#1a1a1b" roughness={0.6} />;
  return (
    <group {...props}>
      {/* The cabinet: sides, top and plinth, on four casters. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 - 9), H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[18, H - 40, D]} />
          {sideMat}
        </mesh>
      ))}
      <mesh position={[0, H - 10, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, 20, D]} />
        {sideMat}
      </mesh>
      <mesh position={[0, base / 2 + 10, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, base - 20, D]} />
        {sideMat}
      </mesh>
      <mesh position={[0, H / 2, -D / 2 + 6]}>
        <boxGeometry args={[W - 30, H - 40, 6]} />
        {sideMat}
      </mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * (W / 2 - 40), 18, sz * (D / 2 - 40)]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[18, 18, 16, 16]} />
          <meshStandardMaterial color="#222" roughness={0.7} />
        </mesh>
      ))}
      {/* The units' front panels. */}
      {panels.map((p, i) => (
        <mesh key={i} position={[0, p.y, front]} castShadow receiveShadow>
          <boxGeometry args={[482, p.h - 1.2, 5]} />
          <meshStandardMaterial color={p.colour} roughness={0.42} metalness={p.colour === '#a9abad' ? 0.8 : 0.3} />
        </mesh>
      ))}
      {/* Preamp: two lit VU meters and four big cream knobs. */}
      {[-30, 190].map((x) => (
        <mesh key={x} position={[x, pre.y, front + 2.6]} material={parts.meter}>
          <planeGeometry args={[70, 42]} />
        </mesh>
      ))}
      <Many geometry={kit.knob} material={kit.cream} at={big} scale={big.map(() => [16, 18, 16] as V3)} />
      {/* Power conditioner: an amber voltage readout and a red switch. */}
      <mesh position={[-120, power.y, front + 2.6]} material={parts.amber}>
        <planeGeometry args={[60, 18]} />
      </mesh>
      <mesh position={[200, power.y, front + 2.6]} material={parts.red}>
        <planeGeometry args={[18, 12]} />
      </mesh>
      {/* Effects unit: a blue display and a row of knobs. */}
      <mesh position={[-150, fx.y + 6, front + 2.6]} material={parts.blue}>
        <planeGeometry args={[110, 30]} />
      </mesh>
      <Many geometry={kit.knob} material={kit.black} at={fxKnobs} scale={fxKnobs.map(() => [11, 16, 11] as V3)} />
      {/* Patchbay: two rows of 24 jacks. */}
      <Many geometry={kit.disc} material={kit.hole} at={jacks} scale={jacks.map(() => [4, 4, 1] as V3)} />
      {/* Compressor: a VU meter and five knobs. */}
      <mesh position={[-130, comp.y, front + 2.6]} material={parts.meter}>
        <planeGeometry args={[70, 42]} />
      </mesh>
      <Many geometry={kit.knob} material={kit.black} at={compKnobs} scale={compKnobs.map(() => [12, 16, 12] as V3)} />
      <group position={[0, H, 10]} rotation={[0.04, 0, 0]}>
        <DrumMachine />
      </group>
    </group>
  );
}

/**
 * A white pegboard (800 × 1000) on the wall with patch cables hanging from four hooks in bunches
 * of colour, the plugs dangling at the ends. Its back is at the origin, facing +z.
 */
export function CablePegboard(props: ThreeElements['group']) {
  const [W, H] = [800, 1000];
  const { board, tubes, plugs, tips, colours } = useMemo(() => {
    // The board's holes: a grid of dark dots on white.
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 320;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ecebe6';
    g.fillRect(0, 0, 256, 320);
    g.fillStyle = '#3a3a3a';
    for (let y = 8; y < 320; y += 8.2) for (let x = 8; x < 256; x += 8.2) g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    const board = new THREE.CanvasTexture(c);
    board.colorSpace = THREE.SRGBColorSpace;
    board.anisotropy = 8;
    // The cables: each hangs by its middle from a hook, two strands falling to plugs.
    const colours = ['#e2622b', '#2b8fb3', '#e8c547', '#1d1d1f'];
    let seed = 9;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tubes: THREE.BufferGeometry[] = [];
    const plugParts: THREE.BufferGeometry[] = [];
    const tipParts: THREE.BufferGeometry[] = [];
    colours.forEach((_, h) => {
      const hx = -270 + h * 180;
      const hy = H / 2 - 160;
      const strands: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 7; k++) {
        const drop = 260 + rnd() * 260;
        const z = 32 + k * 3.5;
        for (const side of [-1, 1]) {
          const spread = side * (6 + k * 2 + rnd() * 10);
          const end = new THREE.Vector3(hx + spread * 1.8, hy - drop, z + rnd() * 6);
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(hx, hy + 4, z),
            new THREE.Vector3(hx + spread, hy - 20, z),
            new THREE.Vector3(hx + spread * 1.5, hy - drop * 0.5, z + 2),
            end,
          ]);
          strands.push(new THREE.TubeGeometry(curve, 24, 1.9, 6));
          // The plug, pointing down from the cable's end.
          const body = new THREE.CylinderGeometry(4.8, 4, 26, 10);
          body.translate(end.x, end.y - 13, end.z);
          plugParts.push(body);
          const tip = new THREE.CylinderGeometry(1.75, 1.75, 14, 8);
          tip.translate(end.x, end.y - 33, end.z);
          tipParts.push(tip);
        }
      }
      tubes.push(mergeGeometries(strands)!);
      strands.forEach((s) => s.dispose());
    });
    const plugs = mergeGeometries(plugParts)!;
    const tips = mergeGeometries(tipParts)!;
    plugParts.forEach((p) => p.dispose());
    tipParts.forEach((p) => p.dispose());
    return { board, tubes, plugs, tips, colours };
  }, [H]);
  useEffect(() => () => {
    board.dispose();
    tubes.forEach((t) => t.dispose());
    plugs.dispose();
    tips.dispose();
  }, [board, tubes, plugs, tips]);
  return (
    <group {...props}>
      <mesh position={[0, 0, 12]} castShadow receiveShadow>
        <boxGeometry args={[W, H, 6]} />
        <meshStandardMaterial map={board} roughness={0.6} />
      </mesh>
      {colours.map((c, i) => (
        <group key={c}>
          <mesh geometry={tubes[i]} castShadow>
            <meshStandardMaterial color={c} roughness={0.55} />
          </mesh>
          {/* The hook. */}
          <mesh position={[-270 + i * 180, H / 2 - 160, 28]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[3, 3, 34, 8]} />
            <meshStandardMaterial color="#9a9a9a" roughness={0.3} metalness={1} />
          </mesh>
        </group>
      ))}
      <mesh geometry={plugs} castShadow>
        <meshStandardMaterial color="#202022" roughness={0.5} />
      </mesh>
      <mesh geometry={tips}>
        <meshStandardMaterial color="#d6d3cc" roughness={0.22} metalness={1} />
      </mesh>
    </group>
  );
}

/**
 * A 3-way active midfield monitor after the Neumann KH 310 (256 × 412 × 328 mm): a rounded
 * anthracite cabinet; an 8.25-inch woofer below; above it a broad, shallow waveguide holding a
 * 3-inch midrange dome and a 1-inch tweeter; two bass ports, a badge and a power light. Standing on
 * y = 0, facing +z.
 */
const [MAIN_W, MAIN_H, MAIN_D] = [256, 412, 328];
/** The front baffle's thickness, mm: deep enough for the drivers recessed into it. */
const BAFFLE = 30;
/** Heights of the woofer's and the waveguide's centres above the cabinet's base. */
const WOOFER_Y = 132;
const GUIDE_Y = 300;

function MainMonitor() {
  const [H, D] = [MAIN_H, MAIN_D];
  const front = D / 2;
  const geo = useMemo(() => {
    // The woofer's cone, in its own frame with the axis along +y: rim at y = 0, centre sunk in.
    const cone = new THREE.LatheGeometry([[0, -24], [22, -24], [26, -20], [86, -3], [90, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 64);
    // The waveguide: a broad dish, a little wider than tall, sunk into the baffle.
    const guide = new THREE.LatheGeometry([[0, -18], [44, -18], [70, -12], [100, -4], [112, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 72);
    guide.scale(1, 1, 0.82);
    return {
      // The body stops short of the front; the baffle in front of it has real openings for the
      // woofer and the waveguide, so the recessed drivers show through.
      cab: new RoundedBoxGeometry(MAIN_W, MAIN_H, MAIN_D - BAFFLE, 6, 22),
      baffle: (() => {
        const [w, h, r] = [MAIN_W / 2, MAIN_H / 2, 22];
        const outline = new THREE.Shape();
        outline.moveTo(-w + r, -h);
        outline.lineTo(w - r, -h);
        outline.quadraticCurveTo(w, -h, w, -h + r);
        outline.lineTo(w, h - r);
        outline.quadraticCurveTo(w, h, w - r, h);
        outline.lineTo(-w + r, h);
        outline.quadraticCurveTo(-w, h, -w, h - r);
        outline.lineTo(-w, -h + r);
        outline.quadraticCurveTo(-w, -h, -w + r, -h);
        const woofer = new THREE.Path();
        woofer.absellipse(0, WOOFER_Y - h, 97, 97, 0, Math.PI * 2, true);
        const guide = new THREE.Path();
        guide.absellipse(0, GUIDE_Y - h, 112, 92, 0, Math.PI * 2, true);
        outline.holes.push(woofer, guide);
        const g = new THREE.ExtrudeGeometry(outline, { depth: BAFFLE - 4, bevelEnabled: true, bevelThickness: 2, bevelSize: 2, bevelSegments: 2, curveSegments: 48 });
        return g;
      })(),
      cone,
      guide,
      surround: new THREE.TorusGeometry(93, 6.5, 14, 64),
      bezel: new THREE.TorusGeometry(103, 4, 10, 64),
      // Shallow domes (caps of bigger spheres), as real dust caps and dome drivers are.
      cap: new THREE.SphereGeometry(40, 32, 8, 0, Math.PI * 2, 0, 0.66).translate(0, -40 * Math.cos(0.66), 0),
      mid: new THREE.SphereGeometry(48, 32, 8, 0, Math.PI * 2, 0, 0.72).translate(0, -48 * Math.cos(0.72), 0),
      midRing: new THREE.TorusGeometry(40, 3.5, 10, 48),
      tweeter: new THREE.SphereGeometry(15, 24, 8, 0, Math.PI * 2, 0, 1.1).translate(0, -15 * Math.cos(1.1), 0),
      tweeterRing: new THREE.TorusGeometry(17, 2.5, 8, 40),
      port: new THREE.CapsuleGeometry(9, 40, 6, 16),
      badge: new THREE.BoxGeometry(46, 9, 1.5),
      led: new THREE.CircleGeometry(2.4, 16),
    };
  }, []);
  const mat = useMemo(() => ({
    cab: new THREE.MeshPhysicalMaterial({ color: '#3a3c40', roughness: 0.48, metalness: 0.25, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    guide: new THREE.MeshPhysicalMaterial({ color: '#17181a', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide }),
    cone: new THREE.MeshStandardMaterial({ color: '#3a3b3d', roughness: 0.6, metalness: 0.35, side: THREE.DoubleSide }),
    rubber: new THREE.MeshStandardMaterial({ color: '#111112', roughness: 0.85 }),
    fabric: new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: '#c8c8c6', roughness: 0.22, metalness: 1 }),
    hole: new THREE.MeshBasicMaterial({ color: '#030303' }),
    led: glow(0.6, 1.2, 2.2),
  }), []);
  useEffect(() => () => {
    Object.values(geo).forEach((g) => g.dispose());
    Object.values(mat).forEach((m) => m.dispose());
  }, [geo, mat]);
  // Drivers face +z: their frames (axis +y) turned a quarter about x.
  const face: [number, number, number] = [Math.PI / 2, 0, 0];
  const wooferY = WOOFER_Y;
  const guideY = GUIDE_Y;
  return (
    <group>
      <mesh geometry={geo.cab} material={mat.cab} position={[0, H / 2, -BAFFLE / 2]} castShadow receiveShadow />
      <mesh geometry={geo.baffle} material={mat.cab} position={[0, H / 2, front - BAFFLE + 2]} castShadow receiveShadow />
      <group position={[0, wooferY, front + 0.5]} rotation={face}>
        <mesh geometry={geo.cone} material={mat.cone} />
        <mesh geometry={geo.cap} material={mat.cone} position={[0, -21, 0]} />
        <mesh geometry={geo.surround} material={mat.rubber} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.bezel} material={mat.guide} rotation={[Math.PI / 2, 0, 0]} />
      </group>
      <group position={[0, guideY, front + 0.5]} rotation={face}>
        <mesh geometry={geo.guide} material={mat.guide} />
        {/* The midrange dome low in the waveguide, the tweeter in its middle above. */}
        <group position={[0, -17, 34]}>
          <mesh geometry={geo.mid} material={mat.fabric} />
          <mesh geometry={geo.midRing} material={mat.rubber} rotation={[Math.PI / 2, 0, 0]} />
        </group>
        <group position={[0, -18, -38]}>
          <mesh geometry={geo.tweeter} material={mat.metal} />
          <mesh geometry={geo.tweeterRing} material={mat.rubber} rotation={[Math.PI / 2, 0, 0]} />
        </group>
      </group>
      {/* Two bass ports low on the baffle, the badge and power light between them. */}
      {[-70, 70].map((x) => (
        <mesh key={x} geometry={geo.port} material={mat.hole} position={[x, 28, front + 0.6]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.05]} />
      ))}
      <mesh geometry={geo.badge} material={mat.metal} position={[0, 30, front + 1]} />
      <mesh geometry={geo.led} material={mat.led} position={[0, 18, front + 1.6]} />
    </group>
  );
}

/**
 * A heavy steel monitor stand: a base plate on four spikes, a hollow square column with a cable
 * channel, and a top plate with isolation pads. `height` to the top of the pads; base at y = 0.
 */
function MonitorStand({ height }: { height: number }) {
  const steel = <meshStandardMaterial color="#202123" roughness={0.5} metalness={0.65} />;
  // Base plate (to 23 mm with its spikes), column, a 12 mm top plate and 10 mm pads.
  const col = height - 23 - 12 - 10;
  return (
    <group>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * 135, 4, sz * 135]}>
          <cylinderGeometry args={[10, 3, 8, 12]} />
          <meshStandardMaterial color="#9a9a98" roughness={0.3} metalness={1} />
        </mesh>
      ))}
      <mesh position={[0, 8 + 7.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[320, 15, 320]} />
        {steel}
      </mesh>
      <mesh position={[0, 23 + col / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[110, col, 110]} />
        {steel}
      </mesh>
      {/* The cable channel down the back of the column. */}
      <mesh position={[0, 23 + col / 2, -56]}>
        <boxGeometry args={[30, col - 40, 2]} />
        <meshStandardMaterial color="#0c0c0d" roughness={0.8} />
      </mesh>
      <mesh position={[0, 23 + col + 6, 0]} castShadow receiveShadow>
        <boxGeometry args={[250, 12, 300]} />
        {steel}
      </mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
        <mesh key={`p${sx}${sz}`} position={[sx * 95, 23 + col + 12 + 5, sz * 115]}>
          <cylinderGeometry args={[16, 16, 10, 20]} />
          <meshStandardMaterial color="#3a3a3a" roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * The pair of midfield monitors on their stands, on the floor (y = 0) either side of `x = 0`, `half`
 * apart from the middle, each turned to face the listener at `listener` (x, z), the tweeters at
 * about seated ear height.
 */
export function MonitorPair({ half, z, listener, ...props }: { half: number; z: number; listener: [number, number] } & ThreeElements['group']) {
  const standH = 920;
  return (
    <group {...props}>
      {[-1, 1].map((s) => {
        const x = s * half;
        const turn = Math.atan2(listener[0] - x, listener[1] - z);
        return (
          <group key={s} position={[x, 0, z]} rotation={[0, turn, 0]}>
            <MonitorStand height={standH} />
            <group position={[0, standH, 0]}>
              <MainMonitor />
            </group>
          </group>
        );
      })}
    </group>
  );
}
