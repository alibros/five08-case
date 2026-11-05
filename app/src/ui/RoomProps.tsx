// Everyday things on the desk beside the case, at their real sizes (mm), so the room view gives a
// sense of scale: an audio interface, headphones on a stand, a mug, a notebook with a pencil on it,
// and a few loose patch cables. All are made from shapes in code, so nothing extra is downloaded.
import type { ThreeElements } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Frees a geometry or material, or every one in a record of them, when it's replaced or unmounted. */
function useDispose(thing: object) {
  useEffect(() => () => {
    const all = 'dispose' in thing ? [thing] : Object.values(thing);
    for (const t of all) if (t && typeof t === 'object' && 'dispose' in t) (t as { dispose(): void }).dispose();
  }, [thing]);
}

/** A 330 ml mug, 82 mm across and 96 mm tall, with coffee in it. */
function Mug(props: ThreeElements['group']) {
  const body = useMemo(() => {
    // Outside from the foot up to the rim, then down the inside: one closed profile, turned.
    const p = [
      [0, 0], [34, 0], [37.5, 1.5], [39.5, 6], [41, 20], [41, 94], [40.6, 95.6], [39.4, 96], [37.8, 95.4],
      [37.4, 92], [37.4, 12], [35, 9], [0, 8.5],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(p, 64);
  }, []);
  const handle = useMemo(() => new THREE.TorusGeometry(25, 5.2, 16, 40, Math.PI * 1.15), []);
  const coffee = useMemo(() => new THREE.CircleGeometry(37.5, 48), []);
  const glaze = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#e8e3d8', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.12 }), []);
  const drink = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#2a1608', roughness: 0.15, clearcoat: 1 }), []);
  useDispose(body);
  useDispose(handle);
  useDispose(coffee);
  useDispose(glaze);
  useDispose(drink);
  return (
    <group {...props}>
      <mesh geometry={body} material={glaze} castShadow receiveShadow />
      <mesh geometry={handle} material={glaze} position={[36, 52, 0]} rotation={[0, 0, -Math.PI * 0.575]} castShadow />
      <mesh geometry={coffee} material={drink} position={[0, 72, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>
  );
}

/** A closed A5 notebook (148 × 210 mm) with an elastic band, and a pencil lying on it. */
function Notebook(props: ThreeElements['group']) {
  const [w, d, t] = [148, 210, 13];
  const geo = useMemo(() => ({
    block: new THREE.BoxGeometry(w, t, d),
    band: new THREE.BoxGeometry(6, t + 1.2, d + 1.2),
    shaft: new THREE.CylinderGeometry(3.6, 3.6, 150, 6),
    tip: new THREE.CylinderGeometry(1.1, 3.6, 17, 6),
    lead: new THREE.ConeGeometry(1.1, 3.5, 12),
    ferrule: new THREE.CylinderGeometry(3.85, 3.85, 9, 16),
    rubber: new THREE.CylinderGeometry(3.6, 3.6, 6, 16),
  }), [w, d, t]);
  const mat = useMemo(() => {
    const cover = new THREE.MeshStandardMaterial({ color: '#23302a', roughness: 0.75 });
    const paper = new THREE.MeshStandardMaterial({ color: '#ebe4d2', roughness: 0.95 });
    return {
      // Box faces: +x, −x (the spine), +y, −y, +z, −z.
      block: [paper, cover, cover, cover, paper, paper],
      cover, paper,
      band: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6 }),
      paint: new THREE.MeshStandardMaterial({ color: '#e3ad26', roughness: 0.45 }),
      wood: new THREE.MeshStandardMaterial({ color: '#d8b385', roughness: 0.85 }),
      graphite: new THREE.MeshStandardMaterial({ color: '#2b2b2e', roughness: 0.4, metalness: 0.5 }),
      metal: new THREE.MeshStandardMaterial({ color: '#c9c2b0', roughness: 0.3, metalness: 1 }),
      eraser: new THREE.MeshStandardMaterial({ color: '#d9776f', roughness: 0.8 }),
    };
  }, []);
  useDispose(geo);
  useDispose(mat);
  return (
    <group {...props}>
      <mesh geometry={geo.block} material={mat.block} position={[0, t / 2, 0]} castShadow receiveShadow />
      <mesh geometry={geo.band} material={mat.band} position={[w / 2 - 14, t / 2, 0]} castShadow />
      {/* The pencil, built along y, laid flat across the cover. */}
      <group position={[-8, t + 3.6, 6]} rotation={[0, 0.5, Math.PI / 2]}>
        <mesh geometry={geo.shaft} material={mat.paint} castShadow />
        <mesh geometry={geo.tip} material={mat.wood} position={[0, -83.5, 0]} rotation={[Math.PI, 0, 0]} castShadow />
        <mesh geometry={geo.lead} material={mat.graphite} position={[0, -93.5, 0]} rotation={[Math.PI, 0, 0]} />
        <mesh geometry={geo.ferrule} material={mat.metal} position={[0, 79.5, 0]} castShadow />
        <mesh geometry={geo.rubber} material={mat.eraser} position={[0, 87, 0]} castShadow />
      </group>
    </group>
  );
}

/** One plug of a 3.5 mm patch cable, pointing along +y from its cable end at the origin. */
function Plug({ colour }: { colour: THREE.Material }) {
  const geo = useMemo(() => ({
    relief: new THREE.CylinderGeometry(4.6, 2.6, 10, 20),
    body: new THREE.CylinderGeometry(4.8, 4.8, 18, 20),
    sleeve: new THREE.CylinderGeometry(1.75, 1.75, 12, 16),
    tip: new THREE.SphereGeometry(1.75, 16, 8),
  }), []);
  const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d6d3cc', roughness: 0.22, metalness: 1 }), []);
  useDispose(geo);
  useDispose(metal);
  return (
    <group>
      <mesh geometry={geo.relief} material={colour} position={[0, 5, 0]} castShadow />
      <mesh geometry={geo.body} material={colour} position={[0, 19, 0]} castShadow />
      <mesh geometry={geo.sleeve} material={metal} position={[0, 34, 0]} castShadow />
      <mesh geometry={geo.tip} material={metal} position={[0, 40, 0]} />
    </group>
  );
}

/** A patch cable lying on the desk along the given points (x, z in mm), with a plug at each end. */
function Cable({ points, colour }: { points: [number, number][]; colour: string }) {
  const r = 1.9;
  const plugY = 4.8;
  const { tube, ends } = useMemo(() => {
    // The cable lies on the desk; it rises to the plugs' centres at each end.
    const pts = points.map(([x, z], i) => new THREE.Vector3(x, i === 0 || i === points.length - 1 ? plugY : r, z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const up = new THREE.Vector3(0, 1, 0);
    const ends = [0, 1].map((t) => {
      const at = curve.getPointAt(t);
      const out = curve.getTangentAt(t).setY(0).normalize().multiplyScalar(t === 0 ? -1 : 1);
      return { at, turn: new THREE.Quaternion().setFromUnitVectors(up, out) };
    });
    return { tube: new THREE.TubeGeometry(curve, Math.max(40, points.length * 24), r, 10), ends };
  }, [points]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55 }), [colour]);
  useDispose(tube);
  useDispose(mat);
  return (
    <group>
      <mesh geometry={tube} material={mat} castShadow receiveShadow />
      {ends.map((e, i) => (
        <group key={i} position={e.at} quaternion={e.turn}>
          <Plug colour={mat} />
        </group>
      ))}
    </group>
  );
}

/**
 * Closed-back studio headphones hanging on a desk stand, facing +z. Real proportions: oval ear cups
 * about 105 × 85 mm and 40 mm deep, 170 mm apart inside, under a padded band; the stand 330 mm tall.
 */
function HeadphoneStand(props: ThreeElements['group']) {
  const top = 330;
  const geo = useMemo(() => {
    // The band: an arch over the head, the cups hanging from its ends on short sliders.
    const span = 92;
    const band = new THREE.TorusGeometry(span, 4, 10, 48, Math.PI);
    const pad = new THREE.TorusGeometry(span - 9, 11, 12, 40, Math.PI * 0.55);
    pad.rotateZ(Math.PI * 0.225);
    const cup = new THREE.CylinderGeometry(1, 1, 1, 40);
    const cushion = new THREE.TorusGeometry(1, 0.32, 12, 40);
    return {
      band, pad, cup, cushion,
      slider: new THREE.CylinderGeometry(2.5, 2.5, 40, 8),
      base: new THREE.CylinderGeometry(70, 75, 12, 48),
      pole: new THREE.CylinderGeometry(9, 9, top - 30, 20),
      saddle: new THREE.CylinderGeometry(14, 14, 110, 24, 1, false, 0, Math.PI),
    };
  }, []);
  const mat = useMemo(() => ({
    shell: new THREE.MeshPhysicalMaterial({ color: '#1d1d1f', roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    leather: new THREE.MeshStandardMaterial({ color: '#121212', roughness: 0.6 }),
    metal: new THREE.MeshStandardMaterial({ color: '#b5b3ad', roughness: 0.28, metalness: 1 }),
    stand: new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.4, metalness: 0.7 }),
  }), []);
  useDispose(geo);
  useDispose(mat);
  // The band's inner edge rests on the saddle's top (top - 8 + 14).
  const archTop = top + 6 + 4;
  const cx = 92;
  const cupY = archTop - 92 - 48;
  return (
    <group {...props}>
      <mesh geometry={geo.base} material={mat.stand} position={[0, 6, 0]} castShadow receiveShadow />
      <mesh geometry={geo.pole} material={mat.stand} position={[0, 12 + (top - 30) / 2, 0]} castShadow />
      {/* The curved rest the band sits on. */}
      <mesh geometry={geo.saddle} material={mat.stand} position={[0, top - 8, 0]} rotation={[Math.PI / 2, 0, -Math.PI / 2]} castShadow />
      <group position={[0, archTop - 92, 0]}>
        <mesh geometry={geo.band} material={mat.metal} castShadow />
        <mesh geometry={geo.pad} material={mat.leather} castShadow />
      </group>
      {[-1, 1].map((sgn) => (
        <group key={sgn} position={[sgn * cx, 0, 0]}>
          <mesh geometry={geo.slider} material={mat.metal} position={[0, archTop - 92 - 18, 0]} />
          {/* The cup, its axis across (x; the group's turn makes its local +y point to −x): an oval
              shell outboard with a leather cushion on the inner face. */}
          <group position={[sgn * 4, cupY, 0]} rotation={[0, 0, Math.PI / 2]}>
            <mesh geometry={geo.cup} material={mat.shell} scale={[52, 40, 43]} position={[0, -sgn * 6, 0]} castShadow />
            <mesh geometry={geo.cushion} material={mat.leather} scale={[42, 34, 34]} rotation={[Math.PI / 2, 0, 0]} position={[0, sgn * 16, 0]} castShadow />
          </group>
        </group>
      ))}
    </group>
  );
}

/** A two-channel USB audio interface (190 × 48 × 140 mm), facing +z. */
function Interface(props: ThreeElements['group']) {
  const [w, h, d] = [190, 48, 140];
  const geo = useMemo(() => ({
    body: new RoundedBoxGeometry(190, 48, 140, 3, 5),
    big: new THREE.CylinderGeometry(15, 16, 16, 32),
    small: new THREE.CylinderGeometry(7, 7.5, 12, 24),
    combo: new THREE.CircleGeometry(11, 24),
    led: new THREE.PlaneGeometry(3, 2.4),
  }), []);
  const mat = useMemo(() => ({
    body: new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.4, metalness: 0.35 }),
    knob: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.45 }),
    hole: new THREE.MeshStandardMaterial({ color: '#0a0a0a', roughness: 0.6 }),
    green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 7, 1.8), toneMapped: false }),
    off: new THREE.MeshStandardMaterial({ color: '#1d2a1f', roughness: 0.5 }),
  }), []);
  useDispose(geo);
  useDispose(mat);
  return (
    <group {...props}>
      <mesh geometry={geo.body} material={mat.body} position={[0, h / 2, 0]} castShadow receiveShadow />
      {/* Two inputs on the front, gain and level knobs on top, a meter beside each gain knob. */}
      {[-60, -28].map((x) => <mesh key={x} geometry={geo.combo} material={mat.hole} position={[x, h / 2, d / 2 + 0.5]} />)}
      {[-50, 0].map((x) => <mesh key={x} geometry={geo.small} material={mat.knob} position={[x, h + 6, 20]} castShadow />)}
      <mesh geometry={geo.big} material={mat.knob} position={[52, h + 8, 0]} castShadow />
      {[-50, 0].flatMap((x) => [0, 1, 2, 3, 4].map((i) => (
        <mesh key={`${x}${i}`} geometry={geo.led} material={i < 3 ? mat.green : mat.off} position={[x - 18 + i * 5, h + 0.3, -16]} rotation={[-Math.PI / 2, 0, 0]} />
      )))}
      <mesh position={[w / 2 - 14, h + 0.3, d / 2 - 14]} rotation={[-Math.PI / 2, 0, 0]} geometry={geo.led} material={mat.green} />
    </group>
  );
}

/** A cable from a point on the desk, back over the desk's back edge, down behind it and away across the floor. */
function DropCable({ from, x, deskBack }: { from: THREE.Vector3; x: number; deskBack: number }) {
  const { tube, mat } = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      from,
      new THREE.Vector3((from.x * 2 + x) / 3, 3, (from.z + deskBack) / 2),
      new THREE.Vector3(x, 3, deskBack + 12),
      new THREE.Vector3(x, -25, deskBack - 8),
      new THREE.Vector3(x, -600, deskBack - 14),
      new THREE.Vector3(x, -737, deskBack - 90),
      new THREE.Vector3(x * 1.1, -737, deskBack - 420),
    ], false, 'centripetal');
    return { tube: new THREE.TubeGeometry(curve, 80, 2.6, 8), mat: new THREE.MeshStandardMaterial({ color: '#121212', roughness: 0.6 }) };
  }, [from, x, deskBack]);
  useDispose(tube);
  useDispose(mat);
  return <mesh geometry={tube} material={mat} castShadow receiveShadow />;
}

/**
 * The props, arranged round a case of the given width and depth standing centred on the origin
 * (x across, z towards the front), with `front` mm of desk in front of it and `back` behind.
 */
export default function RoomProps({ width, depth, front, back }: { width: number; depth: number; front: number; back: number }) {
  const zf = depth / 2;
  // Cables in the free strip in front of the case, kept clear of the desk's front edge.
  const reach = Math.min(front - 60, 220);
  const lane = (k: number) => zf + 40 + reach * k;
  // Either side of the case towards the back: the interface on the left, headphones on the right.
  const side = width / 2 + 260;
  const mz = -zf - back + 135;
  const deskBack = -zf - back;
  return (
    <group>
      {/* The interface, with its USB lead over the back of the desk, and the headphones. */}
      <Interface position={[-side - 40, 0, mz + 40]} rotation={[0, 0.3, 0]} />
      <DropCable from={new THREE.Vector3(-side - 55, 20, mz - 25)} x={-side + 30} deskBack={deskBack} />
      <HeadphoneStand position={[side + 60, 0, mz + 60]} rotation={[0, -0.5, 0]} />
      <Mug position={[width / 2 + 120, 0, zf + 70]} rotation={[0, -0.9, 0]} />
      <Notebook position={[-width / 2 - 200, 0, Math.min(zf + 140, zf + front - 130)]} rotation={[0, 0.22, 0]} />
      <Cable colour="#e2622b" points={[
        [-width * 0.32, lane(0.15)], [-width * 0.18, lane(0.55)], [-width * 0.02, lane(0.35)], [width * 0.1, lane(0.75)], [width * 0.04, lane(1)],
      ]} />
      <Cable colour="#2b8fb3" points={[
        [width * 0.16, lane(0.1)], [width * 0.28, lane(0.45)], [width * 0.22, lane(0.8)], [width * 0.36, lane(0.6)],
      ]} />
      <Cable colour="#1d1d1f" points={[
        [-width / 2 - 25, lane(0.05)], [-width / 2 - 75, lane(0.35)], [-width / 2 - 35, lane(0.7)], [-width / 2 - 95, lane(0.95)],
      ]} />
    </group>
  );
}
