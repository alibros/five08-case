// The realistic scene: the case on a desk in a home music studio, with monitors, a mug, a notebook
// and patch cables beside it for scale. Daylight from the window casts soft shadows, a lamp adds
// warm light, and ambient occlusion darkens the creases. Loaded only when the scene is switched on,
// so the normal view doesn't carry it.
import { Environment, Lightformer, useTexture } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import RoomProps from './RoomProps';
import StudioRoom from './StudioRoom';
import { roomFor, windowCentre } from './studioLayout';

const BASE = `${import.meta.env.BASE_URL}scene/`;
/** Poly Haven texture sets (CC0): colour, surface relief and roughness. */
const textures = (name: string) => ({
  map: `${BASE}${name}_diff_1k.jpg`,
  normalMap: `${BASE}${name}_nor_gl_1k.jpg`,
  roughnessMap: `${BASE}${name}_rough_1k.jpg`,
});
/** The floor's oak herringbone parquet; one repeat of it covers 3.4 m. */
const PARQUET = textures('herringbone_parquet');

/** Height of the desk top above the floor, mm. */
const DESK_HEIGHT = 740;
/** Free desk behind the case, mm. */
const DESK_BACK = 150;
const LEG = 50;
const STEEL = '#1c1c1e';

/** The desk's size and where it sits, for a case of the given footprint centred on the origin. */
function deskFor(width: number, depth: number) {
  const w = Math.max(1600, width + 1100);
  const d = Math.max(750, depth + 420);
  // The case near the back, against the wall, with the free desk in front of it.
  const z = -depth / 2 - DESK_BACK + d / 2;
  return { w, d, z, back: z - d / 2, front: d - depth - DESK_BACK };
}

/**
 * Copies of a texture set tiled over a w × d mm surface, one repeat per `tile` mm, optionally
 * turned a quarter (so a grain runs along w). Copies, so the cached textures aren't changed.
 */
function useTiled(set: typeof PARQUET, w: number, d: number, tile: number, turn: boolean) {
  const loaded = useTexture(set);
  const anisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const tex = useMemo(() => {
    const out = {} as typeof loaded;
    for (const key of Object.keys(loaded) as (keyof typeof loaded)[]) {
      const t = loaded[key].clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(w / tile, d / tile);
      t.center.set(0.5, 0.5);
      t.rotation = turn ? Math.PI / 2 : 0;
      t.anisotropy = anisotropy;
      t.colorSpace = key === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      out[key] = t;
    }
    return out;
  }, [loaded, w, d, tile, turn, anisotropy]);
  useEffect(() => () => Object.values(tex).forEach((t) => t.dispose()), [tex]);
  return tex;
}

function Desk({ w, d, z }: { w: number; d: number; z: number }) {
  const thick = 26;
  const legH = DESK_HEIGHT - thick;
  const inset = 45;
  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * (w / 2 - inset - LEG / 2), sz * (d / 2 - inset - LEG / 2)] as const));
  return (
    <group position={[0, -0.2, z]}>
      {/* A charcoal linoleum top with solid oak edges, as on many studio desks. Box faces: +x, −x,
          +y (the top), −y, +z, −z. */}
      <mesh position={[0, -thick / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[w, thick, d]} />
        {[0, 1, 2, 3, 4, 5].map((i) => i === 2
          ? <meshStandardMaterial key={i} attach={`material-${i}`} color="#34322f" roughness={0.62} envMapIntensity={0.8} />
          : <meshStandardMaterial key={i} attach={`material-${i}`} color="#b3875a" roughness={0.5} />)}
      </mesh>
      {/* A powder-coated steel frame: four legs and a rail round the top. */}
      <group position={[0, -thick, 0]}>
        {legs.map(([x, lz], i) => (
          <mesh key={i} position={[x, -legH / 2, lz]} castShadow receiveShadow>
            <boxGeometry args={[LEG, legH, LEG]} />
            <meshStandardMaterial color={STEEL} roughness={0.55} metalness={0.6} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <mesh key={`x${s}`} position={[0, -35, s * (d / 2 - inset - LEG / 2)]} castShadow>
            <boxGeometry args={[w - 2 * inset - LEG, 70, 20]} />
            <meshStandardMaterial color={STEEL} roughness={0.55} metalness={0.6} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <mesh key={`z${s}`} position={[s * (w / 2 - inset - LEG / 2), -35, 0]} castShadow>
            <boxGeometry args={[20, 70, d - 2 * inset - LEG]} />
            <meshStandardMaterial color={STEEL} roughness={0.55} metalness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export default function RoomScene({ size, width, depth }: { size: number; width: number; depth: number }) {
  const desk = deskFor(width, depth);
  const room = useMemo(() => roomFor(DESK_HEIGHT, desk.w, size), [desk.w, size]);
  const floorTex = useTiled(PARQUET, room.right - room.left, room.front - room.back, 3400, false);
  // Daylight from the window, aimed at the case.
  // Raised above the window's own height: light from a tall window falls steeply onto a desk near it.
  const sun = windowCentre(room).setY(0).normalize().setY(1.25).normalize().multiplyScalar(size * 3);
  return (
    <>
      {/* What the case reflects: the window, the ceiling light, the lamp, and the dark room. */}
      <Environment resolution={256} frames={1} environmentIntensity={0.55}>
        <color attach="background" args={['#262422']} />
        <Lightformer form="rect" intensity={3} color="#f1f4f8" position={[-6, 2.2, 0.5]} rotation-y={Math.PI / 2} scale={[3.5, 4, 1]} />
        <Lightformer form="rect" intensity={0.8} color="#fff3e2" position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[6, 6, 1]} />
        <Lightformer form="circle" intensity={2} color="#ffb766" position={[-5, 0.3, 4]} scale={[1.2, 1.2, 1]} />
        <Lightformer form="rect" intensity={0.25} color="#a2774e" position={[0, 1, -6]} scale={[8, 6, 1]} />
      </Environment>
      <hemisphereLight args={['#f3eee6', '#3b3530', 0.6]} />
      <directionalLight
        position={sun}
        color="#f4f1ea"
        intensity={2.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={4}
        shadow-bias={-0.0003}
        shadow-normalBias={0.5}
        shadow-camera-left={-size * 2.4}
        shadow-camera-right={size * 2.4}
        shadow-camera-top={size * 2.4}
        shadow-camera-bottom={-size * 2.4}
        shadow-camera-near={size * 0.5}
        shadow-camera-far={size * 8}
      />
      <StudioRoom room={room} deskWidth={desk.w} deskZ={desk.z} deskBack={desk.back} floorTex={floorTex} />
      <Desk w={desk.w} d={desk.d} z={desk.z} />
      <RoomProps width={width} depth={depth} front={desk.front} back={DESK_BACK} />
      <EffectComposer multisampling={4}>
        <N8AO aoRadius={Math.max(20, size * 0.06)} distanceFalloff={1} intensity={2.2} quality="medium" />
        {/* Only what's brighter than white glows: the lamp, the neon, the LEDs, the window. */}
        <Bloom mipmapBlur luminanceThreshold={3.5} luminanceSmoothing={0.3} intensity={0.8} radius={0.75} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <Vignette offset={0.35} darkness={0.42} />
      </EffectComposer>
    </>
  );
}
