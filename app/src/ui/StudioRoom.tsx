// A home music studio round the desk, built at real size (mm): a treated wall behind the desk
// (wood slats lit by a warm LED cove, framed absorbers, a neon, corner bass traps), a sofa, lounge
// chair, plant, sideboard with a turntable and a door (StudioDecor), a cube shelf of records with a lamp on it, a window, a
// wooden floor and a rug. Made from shapes in code, so its scale and perspective are right from
// every angle (a photographed room projected round the desk distorts whatever was near its camera).
import { type ThreeElements, useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AcousticPanel, BassTrap, Books, Diffuser, Door, Downlights, FramedRecords, Model, Neon, PottedCalathea, RecordCrate, Turntable } from './StudioDecor';
import { CablePegboard, GearRack, KeyboardRig, MonitorPair } from './StudioGear';
import { GearShelf, SemiModular, VocalMic } from './StudioInstruments';
import PersianRug from './StudioRug';
import { type RoomBox, windowCentre } from './studioLayout';

const WALL = '#3d3c3f';
const FRAME = '#e9e7e2';

/** One wall: a painted plane facing into the room, w wide, with a skirting board along its foot. */
function Wall({ w, h, floor, ...props }: { w: number; h: number; floor: number } & ThreeElements['group']) {
  return (
    <group {...props}>
      <mesh position={[0, floor + h / 2, 0]} receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={WALL} roughness={0.95} />
      </mesh>
      <mesh position={[0, floor + 40, 6]}>
        <boxGeometry args={[w, 80, 12]} />
        <meshStandardMaterial color="#1f1f21" roughness={0.6} />
      </mesh>
    </group>
  );
}

/** A warm LED strip in a cove above the slat wall, washing light down over the slats. */
function CoveLight({ room, width }: { room: RoomBox; width: number }) {
  const y = room.ceiling - 150;
  // Two wide, soft spots grazing down the wall stand in for the strip's light: an area light would
  // be truer but needs ~300 KB of lookup tables and costs more per pixel.
  const spots = useMemo(() => [-width / 4, width / 4].map((x) => {
    const l = new THREE.SpotLight('#ffb36b', 1.3, 3200, 1.05, 1, 0);
    l.position.set(x, y - 20, room.back + 260);
    l.target.position.set(x, room.floor + 600, room.back);
    return l;
  }), [width, y, room.back, room.floor]);
  useEffect(() => () => spots.forEach((l) => l.dispose()), [spots]);
  return (
    <group>
      {spots.map((l, i) => (
        <group key={i}>
          <primitive object={l} />
          <primitive object={l.target} />
        </group>
      ))}
      {/* The cove's lip, hiding the strip, with the strip's glow showing under it. */}
      <mesh position={[0, y, room.back + 100]}>
        <boxGeometry args={[width + 120, 24, 200]} />
        <meshStandardMaterial color="#e6e3dd" roughness={0.9} />
      </mesh>
      <mesh position={[0, y - 13, room.back + 60]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, 14]} />
        <meshBasicMaterial color={[7, 5, 3]} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Vertical oak slats on black felt, floor to near the ceiling, centred behind the desk. */
function SlatWall({ room, width }: { room: RoomBox; width: number }) {
  const slat = 27;
  const gap = 14;
  const n = Math.floor(width / (slat + gap));
  const h = room.ceiling - room.floor - 250;
  const ref = useRef<THREE.InstancedMesh>(null);
  const span = n * (slat + gap) - gap;
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      m.makeTranslation(-span / 2 + slat / 2 + i * (slat + gap), 0, 0);
      ref.current!.setMatrixAt(i, m);
      // A little variation from slat to slat, as in real oak.
      c.set('#a27b52').offsetHSL(0, 0, ((i * 7919) % 13) / 13 * 0.06 - 0.03);
      ref.current!.setColorAt(i, c);
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [n, span]);
  return (
    <group position={[0, room.floor + 90 + h / 2, room.back]}>
      <mesh position={[0, 0, 4]}>
        <boxGeometry args={[span + 30, h, 8]} />
        <meshStandardMaterial color="#111112" roughness={1} />
      </mesh>
      <instancedMesh ref={ref} args={[undefined, undefined, n]} position={[0, 0, 8 + 9]} castShadow receiveShadow>
        <boxGeometry args={[slat, h, 18]} />
        <meshStandardMaterial roughness={0.7} />
      </instancedMesh>
    </group>
  );
}

/** A window in the left wall, with a bright overcast sky in it. */
function Window({ room }: { room: RoomBox }) {
  const c = windowCentre(room);
  const [ww, wh] = [1300, 1500];
  const bar = 50;
  return (
    <group position={[room.left + 2, c.y, c.z]} rotation={[0, Math.PI / 2, 0]}>
      <mesh>
        <planeGeometry args={[ww, wh]} />
        <meshBasicMaterial color={[1.6, 1.65, 1.7]} toneMapped={false} />
      </mesh>
      {[
        [0, wh / 2, ww + bar, bar], [0, -wh / 2, ww + bar, bar], [0, 0, ww, bar * 0.6],
      ].map(([x, y, sw, sh], i) => (
        <mesh key={`h${i}`} position={[x, y, 20]}>
          <boxGeometry args={[sw, sh, 40]} />
          <meshStandardMaterial color={FRAME} roughness={0.5} />
        </mesh>
      ))}
      {[-ww / 2, 0, ww / 2].map((x, i) => (
        <mesh key={`v${i}`} position={[x, 0, 20]}>
          <boxGeometry args={[i === 1 ? bar * 0.6 : bar, wh, 40]} />
          <meshStandardMaterial color={FRAME} roughness={0.5} />
        </mesh>
      ))}
      {/* The sill. */}
      <mesh position={[0, -wh / 2 - 30, 70]}>
        <boxGeometry args={[ww + 160, 25, 160]} />
        <meshStandardMaterial color={FRAME} roughness={0.5} />
      </mesh>
    </group>
  );
}

/** A 4 × 2 cube shelf (1470 × 770 × 390) against the left wall, centred at z, full of records, a lamp on top. */
function RecordShelf({ room, z }: { room: RoomBox; z: number }) {
  const [W, H, D] = [1470, 770, 390];
  const outer = 39;
  const inner = 16;
  const cell = (W - 2 * outer - 3 * inner) / 4;
  const cellH = (H - 2 * outer - inner) / 2;
  const records = useRef<THREE.InstancedMesh>(null);
  const perCell = 44;
  const count = 8 * perCell;
  const sleeves = useMemo(() => ['#c8463a', '#e8dcc4', '#1e1e20', '#d79a2b', '#2f5d7c', '#efefe9', '#6b3f63', '#3f6b4c', '#b9b4a8', '#151515', '#d9643f', '#8aa1b1'], []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    let k = 0;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 2; row++) {
        const x0 = -W / 2 + outer + col * (cell + inner);
        const y0 = outer + row * (cellH + inner);
        // Some cubes not quite full, the last records leaning over.
        const fill = Math.floor(perCell * (0.7 + rnd() * 0.3));
        for (let i = 0; i < perCell; i++, k++) {
          if (i >= fill) {
            m.makeScale(0, 0, 0);
          } else {
            const lean = i === fill - 1 ? 0.22 : 0;
            q.setFromEuler(new THREE.Euler(0, 0, -lean));
            p.set(x0 + 4 + i * 6.6 + (lean ? 40 : 0), y0 + 158, (rnd() - 0.5) * 8);
            m.compose(p, q, s);
          }
          records.current!.setMatrixAt(k, m);
          records.current!.setColorAt(k, c.set(sleeves[Math.floor(rnd() * sleeves.length)]));
        }
      }
    }
    records.current!.instanceMatrix.needsUpdate = true;
    if (records.current!.instanceColor) records.current!.instanceColor.needsUpdate = true;
  }, [W, cell, cellH, sleeves]);
  const white = <meshStandardMaterial color="#ecebe7" roughness={0.55} />;
  // Built facing +z with its base at the origin, then turned to face out from the left wall.
  return (
    <group position={[room.left + D / 2 + 5, room.floor, z]} rotation={[0, Math.PI / 2, 0]}>
      <mesh position={[0, outer / 2, 0]} castShadow receiveShadow><boxGeometry args={[W, outer, D]} />{white}</mesh>
      <mesh position={[0, H - outer / 2, 0]} castShadow receiveShadow><boxGeometry args={[W, outer, D]} />{white}</mesh>
      <mesh position={[0, outer + cellH + inner / 2, 0]} receiveShadow><boxGeometry args={[W - 2 * outer, inner, D]} />{white}</mesh>
      {[-1, 1].map((sgn) => (
        <mesh key={sgn} position={[sgn * (W / 2 - outer / 2), H / 2, 0]} castShadow receiveShadow><boxGeometry args={[outer, H - 2 * outer, D]} />{white}</mesh>
      ))}
      {[1, 2, 3].map((i) => (
        <mesh key={i} position={[-W / 2 + outer + i * (cell + inner) - inner / 2, H / 2, 0]} receiveShadow>
          <boxGeometry args={[inner, H - 2 * outer, D]} />{white}
        </mesh>
      ))}
      <mesh position={[0, H / 2, -D / 2 + 2]}><boxGeometry args={[W - 2, H - 2, 4]} />{white}</mesh>
      <instancedMesh ref={records} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[3.5, 314, 314]} />
        <meshStandardMaterial roughness={0.6} />
      </instancedMesh>
      {/* A paper globe lamp, lit. */}
      <group position={[W / 2 - 230, H, 20]}>
        <mesh position={[0, 12, 0]}>
          <cylinderGeometry args={[70, 80, 24, 32]} />
          <meshStandardMaterial color="#2a2522" roughness={0.5} />
        </mesh>
        <mesh position={[0, 24 + 150, 0]}>
          <sphereGeometry args={[150, 48, 24]} />
          <meshStandardMaterial color="#fff1d8" emissive="#ffc780" emissiveIntensity={8} roughness={1} />
        </mesh>
        <pointLight position={[0, 174, 0]} color="#ffb766" intensity={1.4} distance={2600} decay={0} />
      </group>
    </group>
  );
}

/** How far in front of each wall the camera must stay for that wall (and what's on it) to show, mm. */
const CLEAR = { back: 140, left: 450, right: 500, front: 600, ceiling: 40 };

export default function StudioRoom({ room, deskWidth, deskZ, deskBack, floorTex }: {
  room: RoomBox;
  deskWidth: number;
  deskZ: number;
  /** The desk's back edge. */
  deskBack: number;
  floorTex: Record<string, THREE.Texture>;
}) {
  const slats = Math.max(2000, deskWidth + 400);
  const w = room.right - room.left;
  const d = room.front - room.back;
  const h = room.ceiling - room.floor;
  const cx = (room.left + room.right) / 2;
  const cz = (room.back + room.front) / 2;
  const sideboardZ = 300;
  // Each wall, with everything fixed to or standing against it, hides while the camera is behind
  // it (or too close in front), so orbiting round never puts a wall in front of the case.
  const back = useRef<THREE.Group>(null);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null);
  const ceiling = useRef<THREE.Group>(null);
  useFrame(({ camera: { position: p } }) => {
    const show = (g: THREE.Group | null, inside: number, clear: number) => {
      if (g) g.visible = inside > clear;
    };
    show(back.current, p.z - room.back, CLEAR.back);
    show(front.current, room.front - p.z, CLEAR.front);
    show(left.current, p.x - room.left, CLEAR.left);
    show(right.current, room.right - p.x, CLEAR.right);
    show(ceiling.current, room.ceiling - p.y, CLEAR.ceiling);
  });
  return (
    <group>
      <mesh position={[cx, room.floor, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial {...floorTex} roughness={1} envMapIntensity={0.7} />
      </mesh>
      <PersianRug x={0} y={room.floor} z={deskZ + 900} w={2000} d={3000} />
      {/* A rack of outboard gear with a drum machine on it, beside the desk on the right. */}
      {/* The main monitors on stands just behind the desk, turned in to the seat in front of it. */}
      <MonitorPair half={deskWidth / 2 - 110} z={deskBack - 230} listener={[0, deskZ + 900]} position={[0, room.floor, 0]} />
      <GearRack position={[deskWidth / 2 + 440, room.floor, deskZ - 40]} rotation={[0, -0.45, 0]} />
      {/* A vocal mic beside the desk's front left corner, its boom reaching in towards the chair at
          seated mouth height, as for recording vocals at the desk. */}
      <VocalMic height={1180} position={[-(deskWidth / 2 + 420), room.floor, deskZ + 380]} rotation={[0, 1.2, 0]} />
      {/* The keyboards against the left wall, between the window and the back corner. */}
      <KeyboardRig position={[room.left + 450, room.floor, (room.back + 450 + windowCentre(room).z - 650) / 2]} rotation={[0, Math.PI / 2, 0]} />
      <group ref={ceiling}>
        <mesh position={[cx, room.ceiling, cz]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial color="#d8d6d2" roughness={1} />
        </mesh>
        <Downlights room={room} />
      </group>
      {/* The wall behind the desk, treated as a real studio's front wall is: slats in the middle,
          framed absorbers either side, bass traps in the corners. */}
      <group ref={back}>
        <Wall w={w} h={h} floor={room.floor} position={[cx, 0, room.back]} />
        <SlatWall room={room} width={slats} />
        <CoveLight room={room} width={slats} />
        <Neon x={0} y={room.floor + 1450} z={room.back + 26} />
        <CablePegboard position={[-(slats / 2 + 520), room.floor + 1350, room.back]} />
        <AcousticPanel position={[slats / 2 + 420, room.floor + 1450, room.back]} />
        <BassTrap height={h - 16} position={[room.left, room.floor, room.back]} />
        <BassTrap height={h - 16} position={[room.right, room.floor, room.back]} rotation={[0, -Math.PI / 2, 0]} />
      </group>
      {/* The back of the room, behind whoever sits at the desk: a sofa under a diffuser, a lounge
          chair and a plant. */}
      <group ref={front}>
        <Wall w={w} h={h} floor={room.floor} position={[cx, 0, room.front]} rotation={[0, Math.PI, 0]} />
        <Model name="sofa_02" position={[-150, room.floor, room.front - 530]} rotation={[0, Math.PI, 0]} />
        <Diffuser cols={24} rows={12} position={[-150, room.floor + 1500, room.front]} rotation={[0, Math.PI, 0]} />
        <Model name="mid_century_lounge_chair" position={[-1100, room.floor, room.front - 1200]} rotation={[0, 2.55, 0]} />
        <Model name="potted_plant_02" position={[1100, room.floor, room.front - 380]} rotation={[0, 0.6, 0]} />
        <BassTrap height={h - 16} position={[room.right, room.floor, room.front]} rotation={[0, Math.PI, 0]} />
      </group>
      <group ref={left}>
        <Wall w={d} h={h} floor={room.floor} position={[room.left, 0, cz]} rotation={[0, Math.PI / 2, 0]} />
        <Window room={room} />
        <RecordShelf room={room} z={room.front - 1100} />
        <SemiModular position={[room.left + 205, room.floor + 770, room.front - 720]} rotation={[0, Math.PI / 2, 0]} />
        <PottedCalathea position={[room.left + 330, room.floor, room.front - 230]} />
      </group>
      {/* A sideboard with a turntable, framed records on the wall above, and the door. */}
      <group ref={right}>
        <Wall w={d} h={h} floor={room.floor} position={[room.right, 0, cz]} rotation={[0, -Math.PI / 2, 0]} />
        <Model name="modern_wooden_cabinet" position={[room.right - 345, room.floor, sideboardZ]} rotation={[0, -Math.PI / 2, 0]} />
        {/* On the sideboard: a stack of books, a crate of records, the turntable and a small aloe. */}
        <group position={[room.right - 330, room.floor + 680, sideboardZ]} rotation={[0, -Math.PI / 2, 0]}>
          <Books position={[960, 0, 10]} rotation={[0, 0.25, 0]} />
          <RecordCrate position={[480, 0, 0]} rotation={[0, -0.08, 0]} />
          <Turntable position={[-380, 0, 30]} />
          <Model name="potted_plant_04" position={[-960, 0, 40]} />
        </group>
        <FramedRecords position={[room.right, room.floor + 1380, sideboardZ]} rotation={[0, -Math.PI / 2, 0]} />
        <Door position={[room.right, room.floor, room.front - 750]} rotation={[0, -Math.PI / 2, 0]} />
        {/* Across from the keyboards, between the back corner and the sideboard: a tall shelf of gear. */}
        <GearShelf width={Math.min(700, sideboardZ - 1220 - (room.back + 450) - 40)} position={[room.right - 205, room.floor, (room.back + 450 + sideboardZ - 1220) / 2]} rotation={[0, -Math.PI / 2, 0]} />
      </group>
    </group>
  );
}
