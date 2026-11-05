// The things that make the room a studio rather than an empty box, at real size (mm): furniture
// and a plant scanned from real ones (Poly Haven, CC0), and, made from shapes in code, a skyline
// diffuser, a sine-wave neon, framed acoustic panels, corner bass traps, a turntable and a door.
import { useGLTF } from '@react-three/drei';
import type { ThreeElements } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

const MODELS = `${import.meta.env.BASE_URL}scene/models/`;

/**
 * One of the scanned models, by its Poly Haven name, at real size (the files are in metres) and
 * casting shadows. `scale` enlarges it beyond life size, for the plant.
 */
export function Model({ name, node, scale = 1, ...props }: { name: string; node?: string; scale?: number } & ThreeElements['group']) {
  // No Draco: the files aren't compressed, so nothing needs fetching from elsewhere.
  const { scene } = useGLTF(`${MODELS}${name}/${name}.gltf`, false);
  const copy = useMemo(() => {
    // One object out of a file of several (variants of a plant), moved to the origin; or the lot.
    const part = node ? scene.getObjectByName(node) : undefined;
    const c = (part ?? scene).clone(true);
    if (part) c.position.set(0, 0, 0);
    c.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    return c;
  }, [scene, node]);
  return (
    <group {...props}>
      <primitive object={copy} scale={1000 * scale} />
    </group>
  );
}

/** A small seeded random generator, so the room comes out the same every time. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * A skyline diffuser: a grid of square wooden blocks of different depths that scatter sound. Its
 * back is at the group's origin, facing +z.
 */
export function Diffuser({ cols = 12, rows = 12, ...props }: { cols?: number; rows?: number } & ThreeElements['group']) {
  const cell = 50;
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const rnd = random(31);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let i = 0; i < cols * rows; i++) {
      const depth = 20 + Math.floor(rnd() * 7) * 25;
      m.makeScale(1, 1, depth).setPosition(
        (i % cols - (cols - 1) / 2) * cell, (Math.floor(i / cols) - (rows - 1) / 2) * cell, depth / 2,
      );
      ref.current!.setMatrixAt(i, m);
      ref.current!.setColorAt(i, c.set('#b48a5e').offsetHSL(0, 0, (rnd() - 0.5) * 0.06));
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [cols, rows]);
  return (
    <group {...props}>
      <mesh position={[0, 0, 6]} castShadow receiveShadow>
        <boxGeometry args={[cols * cell + 24, rows * cell + 24, 12]} />
        <meshStandardMaterial color="#6b5038" roughness={0.8} />
      </mesh>
      <instancedMesh ref={ref} args={[undefined, undefined, cols * rows]} position={[0, 0, 12]} castShadow receiveShadow>
        <boxGeometry args={[cell - 2, cell - 2, 1]} />
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
    </group>
  );
}

/** A neon sine wave, two cycles, on clear standoffs: centred on (x, y), its back at z. */
export function Neon({ x, y, z, colour = '#ff4f8b' }: { x: number; y: number; z: number; colour?: string }) {
  const { tube, glow } = useMemo(() => {
    const pts = Array.from({ length: 81 }, (_, i) => {
      const t = i / 80;
      return new THREE.Vector3((t - 0.5) * 720, Math.sin(t * Math.PI * 4) * 70, 0);
    });
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 6, 12);
    // Brighter than white, so the glow pass picks it up.
    const glow = new THREE.MeshBasicMaterial({ toneMapped: false });
    glow.color.set(colour).multiplyScalar(18);
    return { tube, glow };
  }, [colour]);
  useEffect(() => () => {
    tube.dispose();
    glow.dispose();
  }, [tube, glow]);
  return (
    <group position={[x, y, z]}>
      <mesh geometry={tube} material={glow} position={[0, 0, 40]} />
      {/* Clear standoffs. Plain see-through, not glass: real transmission would draw the whole
          scene a second time every frame. */}
      {[-300, -90, 90, 300].map((sx) => (
        <mesh key={sx} position={[sx, 0, 18]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[4, 4, 36, 10]} />
          <meshStandardMaterial color="#ffffff" roughness={0.1} transparent opacity={0.35} />
        </mesh>
      ))}
      <pointLight position={[0, 0, 140]} color={colour} intensity={0.5} distance={900} decay={0} />
    </group>
  );
}

/** A framed acoustic panel (600 × 1200 × 100) on a wall, centred on (x, y), its back at z, facing +z. */
export function AcousticPanel({ colour = '#4d5459', ...props }: { colour?: string } & ThreeElements['group']) {
  const [w, h, d] = [600, 1200, 100];
  return (
    <group {...props}>
      <mesh position={[0, 0, d / 2]} castShadow receiveShadow>
        <boxGeometry args={[w - 24, h - 24, d - 6]} />
        <meshStandardMaterial color={colour} roughness={1} />
      </mesh>
      {/* The thin wooden frame round the fabric. */}
      {[[0, h / 2 - 6, w, 12], [0, -h / 2 + 6, w, 12], [w / 2 - 6, 0, 12, h], [-w / 2 + 6, 0, 12, h]].map(([x, y, fw, fh], i) => (
        <mesh key={i} position={[x, y, d / 2]} castShadow>
          <boxGeometry args={[fw, fh, d]} />
          <meshStandardMaterial color="#a98058" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * A floor-to-ceiling bass trap filling a corner: a fabric-covered triangular column, its two
 * backs against the walls. Built for the corner at the origin with the walls along +x and +z.
 */
export function BassTrap({ height, leg = 450, ...props }: { height: number; leg?: number } & ThreeElements['group']) {
  const geo = useMemo(() => {
    const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(leg, 0), new THREE.Vector2(0, -leg)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: true, bevelSize: 8, bevelThickness: 8, bevelSegments: 2 });
    // Extruded along z: stand it up along y, with the triangle on the floor in x and z.
    g.rotateX(-Math.PI / 2);
    return g;
  }, [height, leg]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group {...props}>
      <mesh geometry={geo} castShadow receiveShadow>
        <meshStandardMaterial color="#303438" roughness={1} />
      </mesh>
    </group>
  );
}

/** A belt-drive turntable with a record on it (450 × 120 × 360), standing on y = 0, facing +z. */
export function Turntable(props: ThreeElements['group']) {
  const geo = useMemo(() => ({
    plinth: new THREE.BoxGeometry(450, 70, 360),
    platter: new THREE.CylinderGeometry(150, 150, 22, 64),
    record: new THREE.CylinderGeometry(151, 151, 2, 64),
    label: new THREE.CylinderGeometry(48, 48, 2.4, 40),
    arm: new THREE.CylinderGeometry(3.5, 3.5, 230, 12),
    pivot: new THREE.CylinderGeometry(18, 22, 30, 24),
    head: new THREE.BoxGeometry(20, 8, 34),
    foot: new THREE.CylinderGeometry(22, 25, 14, 20),
  }), []);
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  return (
    <group {...props}>
      {[[-190, -145], [190, -145], [-190, 145], [190, 145]].map(([x, z], i) => (
        <mesh key={i} geometry={geo.foot} position={[x, 7, z]}>
          <meshStandardMaterial color="#111" roughness={0.6} />
        </mesh>
      ))}
      <mesh geometry={geo.plinth} position={[0, 14 + 35, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#3b2416" roughness={0.35} clearcoat={0.8} clearcoatRoughness={0.2} />
      </mesh>
      <group position={[-40, 84, 0]}>
        <mesh geometry={geo.platter} position={[0, 11, 0]} castShadow>
          <meshStandardMaterial color="#c9c9c6" roughness={0.3} metalness={1} />
        </mesh>
        <mesh geometry={geo.record} position={[0, 23, 0]} castShadow>
          <meshPhysicalMaterial color="#0b0b0b" roughness={0.25} clearcoat={1} clearcoatRoughness={0.3} />
        </mesh>
        <mesh geometry={geo.label} position={[0, 23.3, 0]}>
          <meshStandardMaterial color="#d8452e" roughness={0.7} />
        </mesh>
      </group>
      {/* The tone arm, resting off the record. */}
      <mesh geometry={geo.pivot} position={[165, 99, -110]} castShadow>
        <meshStandardMaterial color="#1a1a1a" roughness={0.4} metalness={0.4} />
      </mesh>
      <mesh geometry={geo.arm} position={[175, 118, 0]} rotation={[Math.PI / 2, 0, 0.06]} castShadow>
        <meshStandardMaterial color="#d6d3cc" roughness={0.25} metalness={1} />
      </mesh>
      <mesh geometry={geo.head} position={[170, 114, 118]} castShadow>
        <meshStandardMaterial color="#1a1a1a" roughness={0.4} />
      </mesh>
    </group>
  );
}

/**
 * A painted interior door (900 × 2040) in its frame, with a lever handle, hinges and a light switch
 * beside it. Built on a wall at z = 0 facing +z, the door's foot at y = 0 and its centre at x = 0.
 */
export function Door(props: ThreeElements['group']) {
  const [w, h] = [900, 2040];
  const trim = 70;
  const paint = <meshStandardMaterial color="#e8e6e1" roughness={0.45} />;
  const chrome = <meshStandardMaterial color="#d8d8d8" roughness={0.18} metalness={1} />;
  return (
    <group {...props}>
      {/* The slab, set a little into the wall, with two shallow raised panels. */}
      <mesh position={[0, h / 2, 10]} castShadow receiveShadow>
        <boxGeometry args={[w, h, 40]} />
        {paint}
      </mesh>
      {[h * 0.27, h * 0.7].map((y, i) => (
        <mesh key={i} position={[0, y, 31]} receiveShadow>
          <boxGeometry args={[w - 220, i ? h * 0.42 : h * 0.34, 3]} />
          {paint}
        </mesh>
      ))}
      {/* The architrave round it. */}
      {[[-(w + trim) / 2, h / 2 + trim / 2, trim, h + trim], [(w + trim) / 2, h / 2 + trim / 2, trim, h + trim], [0, h + trim / 2, w + 2 * trim, trim]].map(([x, y, tw, th], i) => (
        <mesh key={i} position={[x, y, 12]} castShadow receiveShadow>
          <boxGeometry args={[tw, th, 24]} />
          {paint}
        </mesh>
      ))}
      {/* The lever handle and its rose, on the side away from the hinges. */}
      <group position={[w / 2 - 75, 1000, 32]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[26, 26, 8, 32]} />
          {chrome}
        </mesh>
        <mesh position={[0, 0, 28]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[8, 8, 50, 16]} />
          {chrome}
        </mesh>
        <mesh position={[-60, 0, 52]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[9, 9, 130, 16]} />
          {chrome}
        </mesh>
      </group>
      {[250, 1000, 1790].map((y) => (
        <mesh key={y} position={[-w / 2 + 2, y, 20]}>
          <boxGeometry args={[6, 100, 30]} />
          {chrome}
        </mesh>
      ))}
      {/* A light switch on the wall beside the door. */}
      <mesh position={[w / 2 + trim + 150, 1150, 5]}>
        <boxGeometry args={[86, 86, 10]} />
        {paint}
      </mesh>
      <mesh position={[w / 2 + trim + 150, 1150, 11]}>
        <boxGeometry args={[24, 40, 6]} />
        <meshStandardMaterial color="#dddad4" roughness={0.4} />
      </mesh>
    </group>
  );
}

/**
 * Three records framed on the wall (each frame 350 mm square), in a row centred on the group's
 * origin, facing +z.
 */
export function FramedRecords(props: ThreeElements['group']) {
  const sleeves = useMemo(() => [
    // An abstract sleeve of stripes, a bold circle, and a plain one with a white label.
    (g: CanvasRenderingContext2D) => {
      ['#e8d9b5', '#d9643f', '#2f5d7c', '#1d1d1f', '#d79a2b'].forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(0, i * 52, 256, 52);
      });
    },
    (g: CanvasRenderingContext2D) => {
      g.fillStyle = '#1b2a34';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#e2622b';
      g.beginPath();
      g.arc(128, 128, 82, 0, Math.PI * 2);
      g.fill();
    },
    (g: CanvasRenderingContext2D) => {
      g.fillStyle = '#ece6d6';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#111';
      g.fillRect(28, 200, 120, 10);
      g.fillRect(28, 216, 70, 6);
    },
  ].map((draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    draw(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }), []);
  useEffect(() => () => sleeves.forEach((t) => t.dispose()), [sleeves]);
  const size = 350;
  return (
    <group {...props}>
      {sleeves.map((tex, i) => (
        <group key={i} position={[(i - 1) * (size + 90), 0, 0]}>
          <mesh position={[0, 0, 12]} castShadow receiveShadow>
            <boxGeometry args={[size, size, 24]} />
            <meshStandardMaterial color="#141414" roughness={0.5} />
          </mesh>
          {/* The sleeve behind glass, inside a white mount. */}
          <mesh position={[0, 0, 24.5]}>
            <planeGeometry args={[size - 30, size - 30]} />
            <meshStandardMaterial color="#f1efe9" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0, 25]}>
            <planeGeometry args={[314 * 0.8, 314 * 0.8]} />
            <meshPhysicalMaterial map={tex} roughness={0.6} clearcoat={1} clearcoatRoughness={0.05} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Recessed ceiling downlights in a grid, their trims glowing (lighting itself comes from the environment). */
export function Downlights({ room }: { room: { ceiling: number; left: number; right: number; back: number; front: number } }) {
  const xs = [room.left * 0.5, room.right * 0.5];
  const zs = [room.back * 0.55, (room.back + room.front) / 2, room.front * 0.7];
  const geo = useMemo(() => ({ trim: new THREE.RingGeometry(42, 58, 40), lens: new THREE.CircleGeometry(42, 40) }), []);
  const mat = useMemo(() => ({
    trim: new THREE.MeshStandardMaterial({ color: '#eeeeec', roughness: 0.4 }),
    lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 4.3, 3.8), toneMapped: false }),
  }), []);
  useEffect(() => () => {
    Object.values(geo).forEach((g) => g.dispose());
    Object.values(mat).forEach((m) => m.dispose());
  }, [geo, mat]);
  return (
    <group>
      {xs.flatMap((x) => zs.map((z) => (
        <group key={`${x},${z}`} position={[x, room.ceiling - 1, z]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh geometry={geo.trim} material={mat.trim} />
          <mesh geometry={geo.lens} material={mat.lens} position={[0, 0, -0.5]} />
        </group>
      )))}
    </group>
  );
}

/** A calathea in a tall glazed ceramic pot on the floor, about 900 mm tall in all. */
export function PottedCalathea(props: ThreeElements['group']) {
  const geo = useMemo(() => new THREE.LatheGeometry([
    [0, 0], [120, 0], [128, 6], [150, 60], [168, 250], [170, 330], [163, 336], [155, 330], [152, 300], [0, 300],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 64), []);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group {...props}>
      <mesh geometry={geo} castShadow receiveShadow>
        <meshPhysicalMaterial color="#2f3a36" roughness={0.35} clearcoat={0.6} clearcoatRoughness={0.25} />
      </mesh>
      <mesh position={[0, 312, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[154, 40]} />
        <meshStandardMaterial color="#2a1f17" roughness={1} />
      </mesh>
      <Model name="calathea_orbifolia_01" node="calathea_orbifolia_01_a" scale={1.35} position={[0, 300, 0]} />
    </group>
  );
}

/** A wooden crate of records (360 × 300 × 340), standing on y = 0, the records' spines facing up. */
export function RecordCrate(props: ThreeElements['group']) {
  const [W, H, D] = [360, 300, 340];
  const t = 14;
  const ref = useRef<THREE.InstancedMesh>(null);
  const n = 34;
  useLayoutEffect(() => {
    const rnd = random(5);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const palette = ['#e8dcc4', '#1e1e20', '#c8463a', '#2f5d7c', '#d79a2b', '#efefe9', '#3f6b4c', '#8aa1b1', '#151515', '#6b3f63'];
    for (let i = 0; i < n; i++) {
      // Filed front to back, each leaning a touch, the front few tipped forward.
      const lean = i < 3 ? 0.35 - i * 0.1 : (rnd() - 0.5) * 0.05;
      m.makeRotationX(lean).setPosition((rnd() - 0.5) * 6, t + 157, -D / 2 + t + 20 + i * 8.6);
      ref.current!.setMatrixAt(i, m);
      ref.current!.setColorAt(i, c.set(palette[Math.floor(rnd() * palette.length)]));
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [D]);
  const wood = <meshStandardMaterial color="#c49a6c" roughness={0.75} />;
  return (
    <group {...props}>
      <mesh position={[0, t / 2, 0]} castShadow receiveShadow><boxGeometry args={[W, t, D]} />{wood}</mesh>
      {[-1, 1].map((s) => (
        <mesh key={`s${s}`} position={[s * (W / 2 - t / 2), H / 2, 0]} castShadow receiveShadow><boxGeometry args={[t, H, D]} />{wood}</mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`e${s}`} position={[0, H * 0.3, s * (D / 2 - t / 2)]} castShadow receiveShadow><boxGeometry args={[W - 2 * t, H * 0.6, t]} />{wood}</mesh>
      ))}
      <instancedMesh ref={ref} args={[undefined, undefined, n]} castShadow receiveShadow>
        <boxGeometry args={[314, 314, 3.5]} />
        <meshStandardMaterial roughness={0.6} />
      </instancedMesh>
    </group>
  );
}

/** A small stack of hardback books lying flat, on y = 0. */
export function Books(props: ThreeElements['group']) {
  const books = [
    { w: 250, d: 190, h: 34, c: '#2d3b33', r: 0 },
    { w: 235, d: 175, h: 26, c: '#b8643c', r: 0.12 },
    { w: 220, d: 160, h: 22, c: '#e3dccd', r: -0.08 },
  ];
  let y = 0;
  return (
    <group {...props}>
      {books.map((b, i) => {
        const at = y + b.h / 2;
        y += b.h;
        return (
          <group key={i} position={[0, at, 0]} rotation={[0, b.r, 0]}>
            {/* Two boards and a spine, with the pages set back between them. */}
            {[1, -1].map((sy) => (
              <mesh key={sy} position={[0, sy * (b.h / 2 - 1.5), 0]} castShadow receiveShadow>
                <boxGeometry args={[b.w, 3, b.d]} />
                <meshStandardMaterial color={b.c} roughness={0.7} />
              </mesh>
            ))}
            <mesh position={[-b.w / 2 + 2, 0, 0]} castShadow>
              <boxGeometry args={[4, b.h, b.d]} />
              <meshStandardMaterial color={b.c} roughness={0.7} />
            </mesh>
            <mesh position={[1, 0, 0]} receiveShadow>
              <boxGeometry args={[b.w - 8, b.h - 6, b.d - 8]} />
              <meshStandardMaterial color="#efe9da" roughness={0.95} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
