// More instruments round the studio, at real size (mm), made from shapes in code: a vocal microphone
// on a boom stand with a pop filter, a desktop semi-modular synth with a couple of patch cables in
// it, and a tall shelf of gear.
import type { ThreeElements } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Books, Model, RecordCrate } from './StudioDecor';
import { DrumMachine } from './StudioGear';

type V3 = [number, number, number];

/** A straight round rod between two points. */
function Rod({ from, to, r, material }: { from: V3; to: V3; r: number; material: THREE.Material }) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return (
    <mesh position={a.clone().add(b).multiplyScalar(0.5)} quaternion={q} material={material} castShadow>
      <cylinderGeometry args={[r, r, a.distanceTo(b), 12]} />
    </mesh>
  );
}

/**
 * A large-diaphragm condenser microphone on a boom stand, every part joined to the next: a tripod
 * under a collar, the pole, a clutch at its top that the boom passes through (counterweight behind),
 * a swivel at the boom's tip carrying an upright shock mount with the mic held in its two rings,
 * and a pop filter on a gooseneck clamped to the boom, in front of the mic's head. The tripod is on
 * y = 0, the boom reaches towards +z, and the mic's head is about `height` off the floor.
 */
export function VocalMic({ height = 1200, ...props }: { height?: number } & ThreeElements['group']) {
  const mat = useMemo(() => ({
    stand: new THREE.MeshStandardMaterial({ color: '#18181a', roughness: 0.45, metalness: 0.6 }),
    body: new THREE.MeshStandardMaterial({ color: '#c9b48a', roughness: 0.3, metalness: 0.9 }),
    grille: new THREE.MeshStandardMaterial({ color: '#8c8478', roughness: 0.55, metalness: 0.8 }),
    mount: new THREE.MeshStandardMaterial({ color: '#202022', roughness: 0.5, metalness: 0.5 }),
    elastic: new THREE.MeshStandardMaterial({ color: '#c43c2e', roughness: 0.7 }),
    pop: new THREE.MeshStandardMaterial({ color: '#0a0a0a', roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  }), []);
  useEffect(() => () => Object.values(mat).forEach((m) => m.dispose()), [mat]);
  const headAbove = 190;
  const ringR = 78;
  const at = useMemo(() => {
    // The boom rises at 22° through the clutch at the pole's top: 560 mm ahead, 300 behind. The
    // mic stands on the swivel at its tip, its head centre `headAbove` higher.
    const rise = THREE.MathUtils.degToRad(22);
    const front = 560;
    const dir = new THREE.Vector3(0, Math.sin(rise), Math.cos(rise));
    const pole = height - headAbove - front * dir.y;
    const clutch = new THREE.Vector3(0, pole, 0);
    const tip = clutch.clone().addScaledVector(dir, front);
    const tail = clutch.clone().addScaledVector(dir, -300);
    // The pop filter: clamped on the boom 40% of the way out, its gooseneck curving up and forward
    // to the bottom of the ring, which stands 110 mm in front of the mic's head.
    const clamp = clutch.clone().addScaledVector(dir, front * 0.4);
    const ring = new THREE.Vector3(tip.x, tip.y + headAbove, tip.z + 110);
    const neck = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(clamp.x, clamp.y + 8, clamp.z),
      new THREE.Vector3(clamp.x + 40, clamp.y + 120, clamp.z + 60),
      new THREE.Vector3(ring.x + 30, ring.y - ringR - 60, ring.z - 10),
      new THREE.Vector3(ring.x, ring.y - ringR - 4, ring.z),
    ]), 40, 3.5, 8);
    const v = (p: THREE.Vector3): V3 => [p.x, p.y, p.z];
    return {
      pole, clutch: v(clutch), tip: v(tip), tail: v(tail), clamp: v(clamp), ring: v(ring), neck,
      along: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir),
    };
  }, [height]);
  useEffect(() => () => at.neck.dispose(), [at]);
  const { pole, clutch, tip, tail, clamp, ring, neck, along } = at;
  return (
    <group {...props}>
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return <Rod key={i} from={[Math.sin(a) * 320, 8, Math.cos(a) * 320]} to={[0, 240, 0]} r={9} material={mat.stand} />;
      })}
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return (
          <mesh key={`f${i}`} position={[Math.sin(a) * 320, 8, Math.cos(a) * 320]} material={mat.mount}>
            <sphereGeometry args={[12, 12, 8]} />
          </mesh>
        );
      })}
      <mesh position={[0, 240, 0]} material={mat.stand}><cylinderGeometry args={[20, 20, 60, 16]} /></mesh>
      <Rod from={[0, 210, 0]} to={[0, pole, 0]} r={11} material={mat.stand} />
      {/* The clutch: a knuckle at the pole's top, the boom passing straight through it. */}
      <mesh position={clutch} rotation={[0, 0, Math.PI / 2]} material={mat.stand}><cylinderGeometry args={[19, 19, 46, 16]} /></mesh>
      <Rod from={tail} to={tip} r={8} material={mat.stand} />
      <mesh position={tail} quaternion={along} material={mat.stand}>
        <cylinderGeometry args={[30, 30, 80, 20]} />
      </mesh>
      {/* The swivel at the tip, and the shock mount standing on it. */}
      <mesh position={tip} rotation={[0, 0, Math.PI / 2]} material={mat.mount}><cylinderGeometry args={[11, 11, 30, 14]} /></mesh>
      <group position={tip}>
        <Rod from={[0, 0, 0]} to={[0, 14, 0]} r={7} material={mat.mount} />
        {/* Two upright bars hold the rings either side of the mic. */}
        {[-1, 1].map((sx) => <Rod key={sx} from={[sx * 46, 14, 0]} to={[sx * 46, 130, 0]} r={3} material={mat.mount} />)}
        <Rod from={[-46, 14, 0]} to={[46, 14, 0]} r={3} material={mat.mount} />
        {[40, 120].map((y) => (
          <group key={y} position={[0, y, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} material={mat.mount}><torusGeometry args={[46, 3.5, 8, 32]} /></mesh>
            {/* The elastic cradle between the ring and the mic's body. */}
            {[0, 1, 2, 3].map((i) => {
              const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
              return <Rod key={i} from={[Math.cos(a) * 44, 0, Math.sin(a) * 44]} to={[Math.cos(a) * 25, y < 80 ? 12 : -12, Math.sin(a) * 25]} r={1.6} material={mat.elastic} />;
            })}
          </group>
        ))}
        {/* The microphone, upright in the cradle: a brass body and a rounded mesh head. */}
        <mesh material={mat.body} position={[0, 85, 0]} castShadow><cylinderGeometry args={[25, 23, 130, 32]} /></mesh>
        <mesh material={mat.body} position={[0, 153, 0]}><cylinderGeometry args={[28, 26, 6, 32]} /></mesh>
        <mesh material={mat.grille} position={[0, headAbove, 0]} castShadow><capsuleGeometry args={[27, 40, 10, 32]} /></mesh>
      </group>
      {/* The pop filter: a clamp on the boom, the gooseneck, and the ring with its mesh. */}
      <mesh position={clamp} material={mat.mount}><boxGeometry args={[30, 26, 34]} /></mesh>
      <mesh geometry={neck} material={mat.stand} castShadow />
      <group position={ring}>
        <mesh material={mat.mount}><torusGeometry args={[ringR, 4, 8, 40]} /></mesh>
        <mesh material={mat.pop}><circleGeometry args={[ringR - 2, 40]} /></mesh>
      </group>
    </group>
  );
}

/**
 * A desktop semi-modular synth (400 × 120 × 240 mm) with walnut cheeks, a sloped black panel of
 * knobs, a patch bay of jacks on the right and two patch cables plugged in. Standing on y = 0,
 * facing +z.
 */
export function SemiModular(props: ThreeElements['group']) {
  const [W, D] = [400, 240];
  const slope = 0.32;
  const geo = useMemo(() => {
    const knob = new THREE.CylinderGeometry(8, 9, 14, 20);
    const jack = new THREE.CylinderGeometry(4, 4, 3, 6);
    const cable = (from: V3, to: V3) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(...from), new THREE.Vector3((from[0] + to[0]) / 2, Math.max(from[1], to[1]) + 70, (from[2] + to[2]) / 2 + 20), new THREE.Vector3(...to),
    ]), 40, 2, 8);
    return { knob, jack, cables: [cable([110, 18, 40], [150, 18, -40]), cable([130, 18, 10], [170, 18, 70])] };
  }, []);
  const mat = useMemo(() => ({
    panel: new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.45, metalness: 0.3 }),
    walnut: new THREE.MeshStandardMaterial({ color: '#5b3a22', roughness: 0.55 }),
    knob: new THREE.MeshStandardMaterial({ color: '#e7e3da', roughness: 0.45 }),
    jack: new THREE.MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.25, metalness: 1 }),
    orange: new THREE.MeshStandardMaterial({ color: '#e2622b', roughness: 0.55 }),
    blue: new THREE.MeshStandardMaterial({ color: '#2b8fb3', roughness: 0.55 }),
  }), []);
  useEffect(() => () => {
    geo.knob.dispose();
    geo.jack.dispose();
    geo.cables.forEach((c) => c.dispose());
    Object.values(mat).forEach((m) => m.dispose());
  }, [geo, mat]);
  const knobs: V3[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) knobs.push([-160 + c * 46, 18, -70 + r * 60]);
  const jacks: V3[] = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) jacks.push([105 + c * 22, 2, -85 + r * 30]);
  return (
    <group {...props}>
      <mesh position={[0, 30, 0]} material={mat.panel} castShadow receiveShadow>
        <boxGeometry args={[W - 40, 60, D]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 - 10), 50, 0]} material={mat.walnut} castShadow receiveShadow>
          <boxGeometry args={[20, 100, D]} />
        </mesh>
      ))}
      {/* The sloped top, carrying the controls. */}
      <group position={[0, 75, 0]} rotation={[slope, 0, 0]}>
        <mesh material={mat.panel} castShadow receiveShadow>
          <boxGeometry args={[W - 40, 8, D + 10]} />
        </mesh>
        {knobs.map((p, i) => <mesh key={`k${i}`} geometry={geo.knob} material={mat.knob} position={[p[0], p[1] - 7, p[2]]} castShadow />)}
        {jacks.map((p, i) => <mesh key={`j${i}`} geometry={geo.jack} material={mat.jack} position={[p[0], p[1] + 4, p[2]]} />)}
        <mesh geometry={geo.cables[0]} material={mat.orange} castShadow />
        <mesh geometry={geo.cables[1]} material={mat.blue} castShadow />
      </group>
    </group>
  );
}

/**
 * A tall oak shelving unit (650 × 1850 × 400 mm) of studio things: a crate of records and books at
 * the bottom, a drum machine, the semi-modular synth, and books with a small plant at the top.
 * Standing on y = 0, open towards +z.
 */
export function GearShelf({ width = 650, ...props }: { width?: number } & ThreeElements['group']) {
  const [H, D] = [1850, 400];
  const t = 20;
  const shelves = [70, 520, 960, 1400, H - t / 2];
  const oak = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b8895a', roughness: 0.6 }), []);
  const back = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2725', roughness: 0.9 }), []);
  useEffect(() => () => {
    oak.dispose();
    back.dispose();
  }, [oak, back]);
  return (
    <group {...props}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (width / 2 - t / 2), H / 2, 0]} material={oak} castShadow receiveShadow>
          <boxGeometry args={[t, H, D]} />
        </mesh>
      ))}
      {shelves.map((y) => (
        <mesh key={y} position={[0, y, 0]} material={oak} castShadow receiveShadow>
          <boxGeometry args={[width - 2 * t, t, D]} />
        </mesh>
      ))}
      <mesh position={[0, H / 2, -D / 2 + 4]} material={back} receiveShadow>
        <boxGeometry args={[width - 2 * t, H - 20, 8]} />
      </mesh>
      {/* What's on it, each standing on its shelf's top. */}
      <RecordCrate position={[-width / 2 + 210, shelves[0] + t / 2, 0]} rotation={[0, 0.05, 0]} />
      <Books position={[width / 2 - 140, shelves[0] + t / 2, 10]} rotation={[0, -0.3, 0]} />
      <group position={[0, shelves[1] + t / 2, 20]} rotation={[0, 0, 0]}>
        <DrumMachine />
      </group>
      <SemiModular position={[0, shelves[2] + t / 2, 20]} />
      <Books position={[-width / 2 + 150, shelves[3] + t / 2, 0]} rotation={[0, 0.15, 0]} />
      <Model name="potted_plant_04" position={[width / 2 - 130, shelves[3] + t / 2, 30]} />
    </group>
  );
}
