import { CameraControls, ContactShadows, Edges, Environment, Grid, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { easings, useSpringValue, type SpringValue } from '@react-spring/web';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import type { Design, PreviewItem } from '../geometry/build';
import { explodeOffset } from '../geometry/explode';
import { useCssVars } from '../useTheme';
import { bounds } from '../geometry/vec';
import { UiIcon } from './uiIcons';
import { Pop } from './motion';
import { reducedMotion, useDismiss } from './spring';
import { FINISH, finishOf, mdfFibre, partLook, plyEdge, toGeometry, woodGrain, type LookSpec } from './viewerLook';
import type { CaseConfig } from '../model/config';
import { colourKind, readSwatch } from '../model/colours';
import { roomReach } from './studioLayout';

type Layer = 'module' | 'ghost' | 'rail' | 'psu' | 'lid' | 'engrave';
const LAYER_LABELS: Record<Layer, string> = { module: 'Modules', ghost: 'Module space', rail: 'Rails', psu: 'Power', lid: 'Lid', engrave: 'Engraving' };
const THEME_VARS = ['--grid-cell', '--grid-section', '--accent', '--contact-shadow'] as const;
type View = 'iso' | 'front' | 'side' | 'top';
const VIEW_LABELS: Record<View, string> = { iso: '3/4', front: 'Front', side: 'Side', top: 'Top' };
/** Camera angles for each preset: azimuth round the vertical, polar from straight down. */
const VIEW_ANGLES: Record<View, [number, number]> = {
  iso: [0.65, 1.1],
  front: [0, 1.45],
  side: [Math.PI / 2, 1.5],
  top: [0, 0.0001],
};

const noRaycast = () => null;
/** The case on a desk in a real room: photographed lighting, soft shadows, ambient occlusion. */
const RoomScene = lazy(() => import('./RoomScene'));
const ROOM_KEY = 'five08-case:room';

/**
 * Camera distance that fits every corner of `box` on screen when looking at
 * `centre` from the given angles (camera-controls' own fitToBox snaps the
 * angle to the nearest 90°). Leaves a margin, and a little more at the bottom
 * for the toolbar.
 */
function fitDistance(box: THREE.Box3, centre: THREE.Vector3, az: number, polar: number, fov: number, aspect: number, margin = 0.88) {
  const back = new THREE.Vector3().setFromSphericalCoords(1, polar, az);
  // Straight down has no "up" of its own: use the far side of the case instead.
  const worldUp = Math.abs(back.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(worldUp, back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right);
  const tanV = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * margin;
  const tanH = tanV * aspect * 1.04;
  let d = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
    const z = p.dot(back);
    d = Math.max(d, z + Math.abs(p.dot(right)) / tanH, z + Math.abs(p.dot(up)) / tanV);
  }
  return d;
}

interface PartProps {
  item: PreviewItem;
  /** Its material and colour, for painted parts (null shows the build colour, e.g. print pieces). */
  look: LookSpec | null;
  /** In paint mode: paints the part on click. */
  onPaint?: (paint: string) => void;
  lit: boolean;
  /** No drawn outlines (the realistic room shows the parts as they are). */
  plain: boolean;
  explode: SpringValue<number>;
  onHover: (name: string | null, e?: ThreeEvent<PointerEvent>) => void;
  onFocus: (obj: THREE.Object3D) => void;
}

/** One preview part. Its explode offset follows the spring without re-rendering React. */
const Part = memo(function Part({ item, look, lit, plain, explode, onHover, onFocus, onPaint }: PartProps) {
  const finish = finishOf(item);
  const geometry = useMemo(() => toGeometry(item, look ? look.texture !== null : finish === 'wood'), [item, finish, look]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const matrix = useMemo(() => new THREE.Matrix4().fromArray(item.matrix), [item]);
  const group = useRef<THREE.Group>(null);
  const last = useRef(NaN);
  useFrame(() => {
    const e = explode.get();
    if (e === last.current || !group.current) return;
    last.current = e;
    group.current.position.set(...explodeOffset(item.explode, e));
  });
  const ghost = finish === 'ghost';
  const see = look ? look.opacity < 1 : ghost;
  const glow = { emissive: lit ? '#ffb547' : '#000000', emissiveIntensity: lit ? 0.16 : 0 };
  const plywood = !!look?.ownShade;
  // Sheet parts draw faces and cut edges with two materials, which attach into this list.
  // Made once per part: a new list on a colour change would drop the materials attached to the old one.
  const split = !!look && !!item.sheet;
  const slots = useMemo<THREE.Material[] | undefined>(() => (split ? [] : undefined), [split]);
  const material = look ? (
    <>
      <meshStandardMaterial
        attach={item.sheet ? 'material-0' : 'material'}
        color={plywood ? item.color : look.face}
        map={look.texture === 'grain' ? woodGrain() : look.texture === 'fibre' ? mdfFibre() : null}
        roughness={look.roughness}
        metalness={0}
        envMapIntensity={look.envMapIntensity ?? 1}
        transparent={see}
        opacity={look.opacity}
        depthWrite={!see}
        side={THREE.DoubleSide}
        {...glow}
      />
      {item.sheet && (
        <meshStandardMaterial
          attach="material-1"
          color={look.edge}
          map={look.texture === 'grain' ? plyEdge(item.sheet) : null}
          roughness={look.texture ? 0.92 : 0.12}
          metalness={0}
          envMapIntensity={look.envMapIntensity ?? 1}
          transparent={look.edgeOpacity < 1}
          opacity={look.edgeOpacity}
          side={THREE.DoubleSide}
          {...glow}
          {...(look.edgeGlow && !lit ? { emissive: look.edgeGlow, emissiveIntensity: 0.55 } : {})}
        />
      )}
    </>
  ) : (
    <meshStandardMaterial
      color={item.color}
      map={finish === 'wood' ? woodGrain() : null}
      transparent={ghost}
      opacity={item.opacity}
      depthWrite={!ghost}
      side={THREE.DoubleSide}
      {...glow}
      {...FINISH[finish]}
    />
  );
  return (
    <group ref={group}>
      <mesh
        geometry={geometry}
        {...(slots ? { material: slots } : {})}
        matrix={matrix}
        matrixAutoUpdate={false}
        castShadow={!see}
        receiveShadow={!see}
        raycast={ghost ? noRaycast : undefined}
        onPointerOver={(e) => { e.stopPropagation(); onHover(item.name, e); }}
        onPointerMove={(e) => { e.stopPropagation(); onHover(item.name, e); }}
        onPointerOut={() => onHover(null)}
        onDoubleClick={(e) => { e.stopPropagation(); onFocus(e.object); }}
        onClick={onPaint && item.paint ? (e) => {
          // A drag to orbit isn't a click.
          if (e.delta > 4) return;
          e.stopPropagation();
          onPaint(item.paint!);
        } : undefined}
      >
        {material}
        {item.edges && !plain && (
          <Edges threshold={25} color={look ? look.line : finish === 'wood' ? '#3b2a18' : '#202226'} lineWidth={1} transparent
            opacity={look ? look.lineOpacity : 0.55} />
        )}
      </mesh>
    </group>
  );
});

/**
 * An engraved photo: a quad just off the panel face, coloured like the burn, with the photo's
 * darkness (or lightness, inverted) as its opacity and the panel's outline as its edge.
 */
function EngravedPhoto({ item, explode }: { item: PreviewItem; explode: SpringValue<number> }) {
  const im = item.image!;
  const invalidate = useThree((s) => s.invalidate);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const geometry = useMemo(() => {
    const [o, u, v] = im.corners;
    const pts = [o, [o[0] + u[0], o[1] + u[1], o[2]], [o[0] + u[0] + v[0], o[1] + u[1] + v[1], o[2]], [o[0] + v[0], o[1] + v[1], o[2]]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts.flat()), 3));
    // Unit square (u right, v down); textures read v up.
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  }, [im]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = Math.min(img.naturalWidth, 1024), h = Math.round((w * img.naturalHeight) / img.naturalWidth);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      // Only inside the panel: its outline mapped into the image's unit square.
      const [o, u, v] = im.corners;
      const det = u[0] * v[1] - u[1] * v[0];
      const toUnit = ([x, y]: [number, number]) => {
        const dx = x - o[0], dy = y - o[1];
        return [((dx * v[1] - dy * v[0]) / det) * w, ((u[0] * dy - u[1] * dx) / det) * h];
      };
      ctx.beginPath();
      for (const c of im.clip) c.forEach((p, i) => { const [x, y] = toUnit(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.clip('evenodd');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const lum = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255;
        const a = px[i + 3] / 255;
        px[i] = px[i + 1] = px[i + 2] = 255;
        px[i + 3] = Math.round(255 * a * (im.invert ? lum : 1 - lum));
      }
      ctx.putImageData(data, 0, 0);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      setTexture(tex);
      invalidate();
    };
    img.src = im.href;
    return () => {
      cancelled = true;
    };
  }, [im, invalidate]);
  useEffect(() => () => texture?.dispose(), [texture]);
  const matrix = useMemo(() => new THREE.Matrix4().fromArray(item.matrix), [item]);
  const group = useRef<THREE.Group>(null);
  const last = useRef(NaN);
  useFrame(() => {
    const e = explode.get();
    if (e === last.current || !group.current) return;
    last.current = e;
    group.current.position.set(...explodeOffset(item.explode, e));
  });
  if (!texture) return null;
  return (
    <group ref={group}>
      <mesh geometry={geometry} matrix={matrix} matrixAutoUpdate={false} raycast={noRaycast}>
        <meshStandardMaterial map={texture} color={item.color} transparent depthWrite={false} roughness={0.9} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
    </group>
  );
}

export interface ViewerApi {
  /** Frames the whole case (or one object), optionally turning to a preset view first. */
  fit(view: View | null, smooth: boolean, target?: THREE.Object3D): void;
}

/** Soft studio lighting, made from shapes in code so nothing is downloaded. */
function Studio({ size }: { size: number }) {
  return (
    <>
      <Environment resolution={256} frames={1} environmentIntensity={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 5, 4]} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={1.1} position={[-6, 2, 1]} rotation-y={Math.PI / 2} scale={[3, 8, 1]} />
        <Lightformer form="rect" intensity={0.6} position={[6, 1.5, -2]} rotation-y={-Math.PI / 2} scale={[3, 6, 1]} />
        <Lightformer form="rect" intensity={0.5} position={[0, 2, -6]} scale={[12, 2, 1]} />
        <Lightformer form="rect" intensity={0.25} color="#f2e2cc" position={[0, -4, 0]} rotation-x={-Math.PI / 2} scale={[12, 12, 1]} />
      </Environment>
      <hemisphereLight args={['#ffffff', '#3a3530', 0.35]} />
      <directionalLight
        position={[size * 0.8, size * 1.6, size * 1.1]}
        intensity={1.7}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.4}
        shadow-camera-left={-size}
        shadow-camera-right={size}
        shadow-camera-top={size}
        shadow-camera-bottom={-size}
        shadow-camera-near={1}
        shadow-camera-far={size * 5}
      />
    </>
  );
}

function Scene({ design, visible, looks, onPaint, hovered, explode, onHover, apiRef, onUserMove, theme, room, embed }: {
  design: Design;
  visible: PreviewItem[];
  looks: Map<string, LookSpec>;
  onPaint?: (paint: string) => void;
  hovered: string | null;
  explode: SpringValue<number>;
  onHover: PartProps['onHover'];
  apiRef: RefObject<ViewerApi | null>;
  onUserMove: () => void;
  theme: Record<(typeof THEME_VARS)[number], string>;
  room: boolean;
  /** Shown inside another page: the wheel scrolls that page instead of zooming. */
  embed?: boolean;
}) {
  const { profile, stats } = design;
  const b = bounds(profile.case.outline);
  // Profile space → scene: depth x → -z, width z → x. Centre the case on the origin, floor on y = 0.
  const offset: [number, number, number] = [-(b.minX + b.maxX) / 2, -b.minY, -stats.internalWidth / 2];
  const size = Math.max(stats.width, stats.depth, stats.height);
  const controls = useRef<CameraControls>(null);
  const caseGroup = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);

  const fit = useCallback<ViewerApi['fit']>((view, smooth, target) => {
    const c = controls.current;
    const obj = target ?? caseGroup.current;
    if (!c || !obj) return;
    obj.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const [az, polar] = view ? VIEW_ANGLES[view] : [c.azimuthAngle, c.polarAngle];
    const cam = c.camera as THREE.PerspectiveCamera;
    const centre = box.getCenter(new THREE.Vector3());
    // Embedded, aim a little below the middle so the case clears the toolbar along the bottom.
    if (embed) centre.y -= (box.max.y - box.min.y) * 0.1;
    // Embedded as a figure, the case fills its plate: the box's corners sit well
    // outside the case's own outline, so a closer fit still keeps it all in view.
    const distance = fitDistance(box, centre, az, polar, cam.fov, cam.aspect, embed ? 1 : 0.88);
    const dir = new THREE.Vector3().setFromSphericalCoords(1, polar, az);
    const eye = centre.clone().addScaledVector(dir, distance);
    c.setLookAt(eye.x, eye.y, eye.z, centre.x, centre.y, centre.z, smooth && !reducedMotion());
    invalidate();
  }, [invalidate, embed]);

  useEffect(() => {
    apiRef.current = { fit };
  }, [apiRef, fit]);

  // Embedded in another page, the wheel scrolls that page instead of zooming (0 is ACTION.NONE).
  // Every render, since the controls can be made anew (a remount resets their buttons).
  useEffect(() => {
    if (embed && controls.current) controls.current.mouseButtons.wheel = 0;
  });
  const focus = useCallback((obj: THREE.Object3D) => fit(null, true, obj), [fit]);

  // Frame the case on first show, and again when it changes size a lot (keeping the current angle).
  const fitted = useRef(0);
  useEffect(() => {
    if (!fitted.current) fit('iso', false);
    else if (Math.abs(size - fitted.current) / fitted.current > 0.2) fit(null, true);
    else return;
    fitted.current = size;
  }, [size, fit]);

  // Keep the depth range in proportion to the case, so the floor grid never shows through.
  const getState = useThree((s) => s.get);
  useEffect(() => {
    const camera = getState().camera as THREE.PerspectiveCamera;
    camera.near = Math.max(2, size * 0.02);
    // The room's walls are several metres away whatever the case's size.
    camera.far = Math.max(size * 40, room ? 16000 : 0);
    camera.updateProjectionMatrix();
    invalidate();
  }, [getState, size, room, invalidate]);

  // Repaint once the theme colours change (the canvas only draws on demand).
  useEffect(() => invalidate(), [theme, room, invalidate]);

  // A new part can miss the frame its shader is still compiling in, and the canvas only draws
  // on demand, so it would stay missing until something else moved: draw again once it's ready.
  useEffect(() => {
    let live = true;
    const { gl, scene, camera } = getState();
    gl.compileAsync(scene, camera).then(() => live && invalidate(), () => live && invalidate());
    return () => {
      live = false;
    };
  }, [visible, getState, invalidate]);

  return (
    <>
      {room ? (
        // The studio lights the case while the room loads.
        <Suspense fallback={<Studio size={size} />}>
          <RoomScene size={size} width={stats.width} depth={stats.depth} />
        </Suspense>
      ) : (
        <Studio size={size} />
      )}
      <group rotation={[0, Math.PI / 2, 0]}>
        <group position={offset} ref={caseGroup}>
          {visible.map((item) => (item.image ? <EngravedPhoto key={item.id} item={item} explode={explode} /> : (
            <Part key={item.id} item={item} look={item.paint ? looks.get(item.paint) ?? null : null} lit={hovered === item.name}
              plain={room} explode={explode} onHover={onHover} onFocus={focus} onPaint={onPaint} />
          )))}
        </group>
      </group>
      {!room && <ContactShadows position={[0, -0.3, 0]} scale={size * 3} resolution={1024} far={size * 0.5} blur={2.6} opacity={0.55} color={theme['--contact-shadow']} />}
      {/* An infinite grid scales its plane by 1 + fadeDistance, so 2 × 2 just reaches the fade-out. A bigger
          plane means huge triangles whose depth goes imprecise, and the grid shows through the case floor. */}
      {!room && <Grid position={[0, -1, 0]} args={[2, 2]} cellSize={10} sectionSize={100} cellThickness={0.6} sectionThickness={1}
        cellColor={theme['--grid-cell']} sectionColor={theme['--grid-section']} fadeDistance={size * 5} fadeStrength={1.6} infiniteGrid />}
      <CameraControls ref={controls} makeDefault minDistance={size * 0.12} maxDistance={room ? roomReach(size) : size * 8} maxPolarAngle={Math.PI * 0.495}
        // In the room, zoom about the case: zooming towards the cursor moves the orbit centre, which
        // there can wander off towards the walls or ceiling.
        smoothTime={0.32} dollyToCursor={!room} onControlStart={onUserMove} />
    </>
  );
}

const HINT_KEY = 'five08-case:orbit-hint';

export default function Viewer3D({ design, cfg, brush, onPaint, onDonePainting, embed = false }: {
  design: Design;
  /** For the colours, which change without a rebuild. */
  cfg: CaseConfig;
  /** The colour being painted with, or null when not painting. */
  brush: string | null;
  onPaint: (paint: string) => void;
  onDonePainting: () => void;
  /** A view-only showcase inside another Five08 page: no room, no hint, no layer menu. */
  embed?: boolean;
}) {
  const theme = useCssVars(THEME_VARS);
  // Print pieces in their own colours, to see where the body is split.
  const [pieces, setPieces] = useState(false);
  const looks = new Map<string, LookSpec>();
  for (const p of design.preview) {
    if (p.paint && !looks.has(p.paint) && !(pieces && p.paint.includes(':body-'))) looks.set(p.paint, partLook(cfg, p.paint));
  }
  const hasPieces = design.preview.some((p) => p.paint?.includes(':body-'));
  const brushSwatch = brush ? readSwatch(colourKind(cfg), brush) : null;
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ module: true, ghost: true, rail: true, psu: true, lid: true, engrave: true });
  const [hovered, setHovered] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<View | null>('iso');
  const [exploded, setExploded] = useState(false);
  const [ready, setReady] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [room, setRoom] = useState(() => {
    if (embed) return false;
    try {
      return localStorage.getItem(ROOM_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleRoom = () => {
    setRoom(!room);
    try {
      localStorage.setItem(ROOM_KEY, room ? '0' : '1');
    } catch {
      // Not critical.
    }
  };
  const [hint, setHint] = useState(() => {
    if (embed) return false;
    try {
      return !localStorage.getItem(HINT_KEY);
    } catch {
      return false;
    }
  });
  const api = useRef<ViewerApi | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const layersRef = useRef<HTMLDivElement>(null);
  const closeLayers = useCallback(() => setLayersOpen(false), [setLayersOpen]);
  useDismiss(layersRef, layersOpen, closeLayers);

  // The explode amount lives in a spring: parts read it every frame, the slider follows it.
  // (Not @react-spring/three: it switches react-spring's global loop to run only inside the
  // canvas, which would stall the interface springs on the other tabs.)
  const explode = useSpringValue(0, {
    config: { tension: 380, friction: 40 },
    onChange: (_, spring) => {
      const e = spring.get();
      const el = slider.current;
      if (el && document.activeElement !== el) el.value = String(e);
      el?.style.setProperty('--pct', `${e * 100}%`);
      invalidateRef.current?.();
    },
  });

  const onHover = useCallback((name: string | null, e?: ThreeEvent<PointerEvent>) => {
    setHovered(name);
    const el = tip.current;
    if (el && e) el.style.transform = `translate(${e.nativeEvent.offsetX + 14}px, ${e.nativeEvent.offsetY + 14}px)`;
  }, []);

  const dismissHint = useCallback(() => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Not critical.
    }
  }, []);
  // The hint goes away a moment after you first move the camera yourself.
  const onUserMove = useCallback(() => {
    setActiveView(null);
    if (hint) setTimeout(dismissHint, 2500);
  }, [hint, dismissHint]);

  const goTo = (v: View) => {
    setActiveView(v);
    api.current?.fit(v, true);
  };

  // Plays the staged explode through in assembly order (or back).
  const playExplode = () => {
    const to = exploded ? 0 : 1;
    setExploded(!exploded);
    explode.start(to, {
      config: { duration: 1600 * Math.abs(to - explode.get()) + 200, easing: easings.easeInOutCubic },
      // Then frame what is there now: exploded parts spread wider than the case.
      onRest: (r) => {
        if (r.finished) api.current?.fit(null, true);
      },
    });
  };

  const visible = design.preview.filter((p) => {
    if (p.group === 'module') return p.opacity < 1 ? layers.ghost : layers.module;
    if (p.group === 'rail') return layers.rail;
    if (p.group === 'psu') return layers.psu;
    if (p.group === 'lid') return layers.lid;
    if (p.group === 'engrave') return layers.engrave;
    return true;
  });
  // Only offer layers this design has (no "Lid" switch without a lid).
  const present = (Object.keys(LAYER_LABELS) as Layer[]).filter((l) => design.preview.some((p) =>
    l === 'module' ? p.group === 'module' && p.opacity === 1 : l === 'ghost' ? p.group === 'module' && p.opacity < 1 : p.group === l));
  const hidden = present.filter((l) => !layers[l]).length;

  return (
    <div className={`viewer ${ready ? 'ready' : ''} ${brush ? 'painting' : ''} ${room ? 'room' : ''}`}>
      <Canvas
        shadows
        frameloop="demand"
        // The room's extra passes (ambient occlusion, glow) cost per pixel: draw it a little coarser.
        dpr={room ? [1, 1.5] : [1, 2]}
        camera={{ position: [600, 500, 800], fov: 32, near: 2, far: 20000 }}
        onCreated={({ gl, invalidate }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
          gl.toneMappingExposure = 1.05;
          invalidateRef.current = invalidate;
          setReady(true);
          // Tell the page this view is embedded in that it can take its still picture away.
          if (embed && window.parent !== window) setTimeout(() => window.parent.postMessage({ type: 'five08:embed-ready' }, location.origin), 600);
        }}
        onPointerMissed={(e) => {
          if (e.type === 'dblclick') {
            setActiveView(null);
            api.current?.fit(null, true);
          }
        }}
      >
        <Scene design={design} visible={visible} looks={looks} onPaint={brush ? onPaint : undefined} hovered={hovered} explode={explode}
          onHover={onHover} apiRef={api} onUserMove={onUserMove} theme={theme} room={room} embed={embed} />
      </Canvas>

      <div ref={tip} className={`hover-tip ${hovered ? 'on' : ''}`} aria-hidden>{hovered}</div>
      {brush && (
        <div className="paint-bar" role="status">
          <i className="swatch-dot" style={{ background: brushSwatch?.hex }} />
          <span>Click a panel to paint it <b>{brushSwatch?.label.toLowerCase() ?? brush}</b></span>
          <button className="pill-btn on" onClick={onDonePainting}>Done</button>
        </div>
      )}
      {hint && !brush && (
        <button className="viewer-hint" onClick={dismissHint}>
          Drag to orbit · scroll to zoom · double-click a part to frame it <span aria-hidden>×</span>
        </button>
      )}

      <div className="viewer-bar">
        <div className="pill explode-pill">
          <button className="pill-btn" onClick={playExplode} aria-pressed={exploded} title={exploded ? 'Put it back together' : 'Take it apart, step by step'}>
            {exploded ? <UiIcon name="collapse" /> : <UiIcon name="expand" />}
            <span>{exploded ? 'Assemble' : 'Explode'}</span>
          </button>
          <input ref={slider} type="range" aria-label="Explode amount" min={0} max={1} step={0.005} defaultValue={0}
            onChange={(e) => {
              const v = Number(e.target.value);
              setExploded(v > 0.5);
              explode.start(v, { config: { tension: 380, friction: 40 } });
            }} />
        </div>
        <div className="pill views-pill">
          {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
            <button key={v} className={`pill-btn ${activeView === v ? 'on' : ''}`} onClick={() => goTo(v)} aria-pressed={activeView === v}>
              {VIEW_LABELS[v]}
            </button>
          ))}
          {!embed && <span className="pill-sep" aria-hidden />}
          {!embed && <div className="menu" ref={layersRef}>
            <button className={`pill-btn ${hidden ? 'dot' : ''}`} onClick={() => setLayersOpen(!layersOpen)} aria-expanded={layersOpen}
              aria-haspopup="true" title="Show or hide parts">
              <UiIcon name="layers" />
              <span className="pill-label">Show</span>
            </button>
            <Pop show={layersOpen} up className="menu-list layers-list">
              {present.map((l) => (
                <label key={l} className="toggle">
                  <input type="checkbox" role="switch" checked={layers[l]} onChange={() => setLayers({ ...layers, [l]: !layers[l] })} />
                  <span>{LAYER_LABELS[l]}</span>
                </label>
              ))}
              {hasPieces && (
                <label className="toggle">
                  <input type="checkbox" role="switch" checked={pieces} onChange={() => setPieces(!pieces)} />
                  <span>Print pieces in colours</span>
                </label>
              )}
              <span className="menu-sep" aria-hidden />
              <label className="toggle">
                <input type="checkbox" role="switch" checked={room} onChange={toggleRoom} />
                <span>Realistic room</span>
              </label>
            </Pop>
          </div>}
        </div>
      </div>
    </div>
  );
}
