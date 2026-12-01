// The stage: one rock on a dark floor, in a pool of soft light with a shadow where it stands, lit by a studio rig
// (a warm key that casts the shadow, a cool fill opposite, sky and floor bounce, a rim from behind, and a soft room
// to reflect; RIGS below). The rock turns slowly on its own; dragged sideways it turns, dragged up and down the camera
// looks from higher or lower; the wheel or a pinch comes closer.
// Nothing is drawn while the stage is off screen or the tab is hidden. With reduced motion nothing moves by itself.
// It draws with WebGPU and nothing else: where a browser has none, there is no stage (createStage gives null).
// Adapted from Foliage's stage, itself from Texture.io's (same author, MIT): the rigs, the floor, the fitting and
// are theirs; the wind, the hover brush and the push are left out, since rock does not move.
import * as THREE from 'three/webgpu';
import { createCaustics, type Caustics } from './caustics';
import { createRenderer } from './renderer';
import { anyEffect, BOUNCE_FLOOR, createEffects, effectsOf, type EffectPipeline, type Effects } from './effects';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { damp, clamp } from './ease';
import { motionOff, onMotionChange } from './prefs';

export const LIGHTINGS = ['studio', 'raking', 'backlit', 'daylight', 'underwater'] as const;
export type Lighting = (typeof LIGHTINGS)[number];

export interface StageOptions {
  lighting?: Lighting;
  /** Hold everything still (no turning): for screenshots. */
  still?: boolean;
  /** How much closer than the fitted view to start (1: fitted). */
  zoom?: number;
  /** Screen-space lighting (effects.ts): bounce light, anti-aliasing over time, reflections on wet rock. All off
   * unless asked for, and with all off the stage draws exactly as it does without them. */
  effects?: Effects;
}

export interface View { turn?: number; tilt?: number; zoom?: number }

export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Puts an object on the stage (null: nothing) and, unless `keepView`, fits the view to it. */
  setSpecimen(object: THREE.Object3D | null, keepView?: boolean): void;
  setLighting(lighting: Lighting): void;
  /** Turns the rock (radians), tilts the camera (radians above level) and comes closer (times the fitted view). */
  setView(view: View): void;
  view(): Required<View>;
  setIdleTurn(on: boolean): void;
  /** Stands the camera `metres` from the rock at the height `eye` (default 1.7 m), looking at its middle, in place
   * of fitting the view to it: the rock as it is seen from that far off. null fits the view again. */
  setRange(metres: number | null, eye?: number): void;
  /** Hides what lies under the ground line (the part of a piece that is buried when it is stood on land). */
  setGroundCut(on: boolean): void;
  /** Turns the screen-space effects on and off (those not named are off). With `smooth` on, a view that has stopped
   * changing is drawn for a few more frames until it has settled, and `render()` draws them all at once. */
  setEffects(effects: Effects): void;
  /** The effects that are on. */
  effects(): Required<Effects>;
  /** Draws one frame from a place in the specimen's own space, looking at another, with a lamp at the eye: for
   * looking along the inside of a cave piece, which the turning view cannot enter. The next ordinary frame returns
   * to the turning view. */
  lookFrom(eye: [number, number, number], at: [number, number, number]): void;
  /** Calls fn after every frame drawn (none is drawn while nothing changes). Returns a function that stops it. */
  onFrame(fn: (dt: number, t: number) => void): () => void;
  /** Draws one frame now. */
  render(): void;
  /** Triangles and draw calls in the last frame. */
  stats(): { triangles: number; calls: number };
  dispose(): void;
}

// Each rig, lit like a product shot on black. Three-point lighting as in G. Millerson, "The Technique of Lighting
// for Television and Film" (1972); the numbers are Foliage's.
// (hemisphere [strength, sky, ground], key / fill [strength, colour, position], rim [strength, position], room
// reflection, pool of light, exposure)
type Light3 = [number, number, [number, number, number]];
type Rig = { hemi: [number, number, number]; key: Light3; fill: Light3; rim: [number, [number, number, number]]; env: number; pool: number; exp: number };
const RIGS: Record<Lighting, Rig> = {
  studio: { hemi: [1.25, 0xc4d4ff, 0x8a6a46], key: [1.3, 0xffeedb, [1.4, 2.2, 1.6]], fill: [1.2, 0xc8d8ff, [-2, 0.5, 1.2]], rim: [2.2, [-1, 1.8, -2]], env: 0.5, pool: 0.2, exp: 1 },
  raking: { hemi: [0.15, 0xc4d4ff, 0x4a3a2a], key: [2.6, 0xfff2e0, [3, 0.4, 0.8]], fill: [0.15, 0xc8d8ff, [-2, 0.6, 1]], rim: [0.5, [-1.5, 1.6, -2]], env: 0.12, pool: 0.08, exp: 1 },
  backlit: { hemi: [0.25, 0xdfe8ff, 0x4a3a2a], key: [0.35, 0xffffff, [1, 1.5, 2]], fill: [0.25, 0xc8d8ff, [-1.5, 0.5, 2]], rim: [4.2, [0.4, 1.8, -2.5]], env: 0.2, pool: 0.12, exp: 1 },
  // (under water: blue-green light from above, little from the sides, and the caustics' own light besides; the stage
  // then also has the water's haze and colour behind the rock)
  underwater: { hemi: [0.85, 0x6fc4cf, 0x143840], key: [0.5, 0xc8f2ea, [0.5, 3, 0.8]], fill: [0.3, 0x4aa0b8, [-2, 0.6, 1.2]], rim: [0.35, [-1, 1.8, -2]], env: 0.25, pool: 0, exp: 1 },
  daylight: { hemi: [0.9, 0xcfe2ff, 0x5a4a38], key: [1.9, 0xfff1d6, [-1.5, 3, 1.5]], fill: [0.2, 0xdde8ff, [2, 0.8, 1]], rim: [0.6, [-1.5, 1.6, -2]], env: 0.8, pool: 0.28, exp: 1 },
};

const FOV = 26;
const FLOOR = 0x5c5348; // the colour of the floor that bounce light comes off (seen only by the bounce)
const IDLE = 1.8; // seconds after letting go before it turns on by itself
const TURN = 0.18; // radians a second, turning on its own
const FILL = 0.7; // the rock stands about this share of the stage's height

/** Builds a stage inside `container` (which sets its size). Gives null where WebGPU is not available; it never throws for that. */
export async function createStage(container: HTMLElement, options: StageOptions = {}): Promise<Stage | null> {
  const still = !!options.still;
  const made = await createRenderer({ alpha: true });
  if (!made) return null;
  const renderer = made;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(still ? 1 : Math.min(2, devicePixelRatio));
  const canvas = renderer.domElement;
  // (laid over its container, never sizing it: a canvas in the flow would grow the container that sizes it)
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab';
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 400);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3530, 1);
  const key = new THREE.DirectionalLight(0xffffff, 1.6), rim = new THREE.DirectionalLight(0xffffff, 2.2), fill = new THREE.DirectionalLight(0xffffff, 0.3);
  scene.add(hemi, key, key.target, rim, rim.target, fill, fill.target);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(2048);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  // (the room reflection)
  const makeEnvironment = () => {
    const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    scene.environment?.dispose();
    scene.environment = pmrem.fromScene(room, 0.04, 0.1, 100, { size: 128 }).texture;
    room.dispose();
    pmrem.dispose();
  };
  makeEnvironment();

  // On the floor: a pool of soft warm light, and an invisible floor that only darkens where it is in shadow.
  const fade = (stops: [number, number][]) => {
    const n = 128, cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const g = cv.getContext('2d')!, grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, a] of stops) grad.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, n, n);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const poolTex = fade([[0, 1], [0.35, 0.55], [0.7, 0.14], [1, 0]]);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: 0xfff1dc, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false }));
  pool.renderOrder = 1;
  pool.position.y = 0.0001;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.55, color: 0x000000, depthWrite: false }));
  floor.receiveShadow = true;
  floor.renderOrder = 2;
  floor.position.y = 0.0002;
  scene.add(pool, floor);
  // A real, lit floor for the bounce light (effects.ts), there only while bounce is on: it takes the rig's light and
  // the rock's shadow like any surface and is drawn, with its depth, into the pictures the bounce reads, so that
  // light comes back up off it on to the rock's lower faces. On the canvas it changes nothing (its blend keeps what
  // is there): the stage's floor to the eye is still the page behind, the pool of light and the shadow.
  // Its colour is a dark warm grey, FLOOR, about a tenth of the light thrown back.
  const bounceFloor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: FLOOR, roughness: 1, metalness: 0, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: true }));
  bounceFloor.material.userData[BOUNCE_FLOOR] = true;
  bounceFloor.receiveShadow = true; bounceFloor.renderOrder = 3; bounceFloor.position.y = 0.0003; bounceFloor.visible = false;
  scene.add(bounceFloor);
  // (shown while bounce is on, except under water, where the sand bed is the floor)
  let bouncing = false, drowned = false;
  const showBounceFloor = () => { bounceFloor.visible = bouncing && !drowned; };

  // The specimen hangs in a pivot on the floor, so it turns about its own middle. (The pivot is a clipping group:
  // the ground cut, when asked for, is its plane, and cuts the specimen alone.)
  const pivot = new THREE.ClippingGroup();
  scene.add(pivot);
  let specimen: THREE.Object3D | null = null;
  let tall = 1, reach = 1, middle = 0.5; // the specimen's height, its widest reach about its own axis, and half its height
  let lighting: Lighting = options.lighting ?? 'studio';
  let turn = 0.6, tilt = 0.16, zoom = Math.max(0.2, options.zoom ?? 1);
  let turnTo = turn, tiltTo = tilt, zoomTo = zoom, idle = !still && !motionOff(), since = IDLE;

  // Under water: haze the colour of the water, and the caustics' light from above (caustics.ts), moving unless the
  // stage is still or motion is off. Made the first time it is wanted.
  let caustics: Caustics | null = null;
  // (and a bed of pale sand for the rock to stand on, wide enough that its edge is lost in the haze)
  const bed = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb9b08f, roughness: 1 }));
  bed.receiveShadow = true; bed.visible = false; bed.position.y = 0.0005; scene.add(bed);
  // (the water's colour is #13505e on the screen. Everything this renderer draws is tone-mapped, the haze and what
  // lies behind the rock too, so the colour handed to it is the one that comes out as that: found by drawing and
  // correcting, in linear light)
  const WATER = new THREE.Color().setRGB(0.02392, 0.09195, 0.11683);
  const sea = (on: boolean, s: number) => {
    if (on && !caustics) { caustics = createCaustics({ size: 512, wave: 1.8 }); scene.add(caustics.light, caustics.light.target); }
    if (caustics) {
      caustics.light.visible = on;
      // (the light's pool and the water's waves are sized to the rock, so a pebble and a sea stack are both netted)
      if (on) { const k = (5 * s) / 40; caustics.light.scale.setScalar(1); caustics.light.angle = Math.atan(1 / 6); caustics.update(clock / k ** 0.5, 0, 0, 0, k); }
    }
    bed.visible = on; bed.scale.setScalar(14 * s); floor.visible = !on; drowned = on; showBounceFloor();
    // (0.12: the haze is mixed in before the tone mapping here, where WebGL mixed it in after, at 0.09; this is the
    // strength that gives the same picture)
    scene.fog = on ? new THREE.FogExp2(WATER, 0.12 / s) : null;
    scene.background = on ? WATER : null;
  };
  const light = () => {
    const r = RIGS[lighting], s = Math.max(tall, reach);
    sea(lighting === 'underwater', s);
    hemi.intensity = r.hemi[0]; hemi.color.setHex(r.hemi[1]); hemi.groundColor.setHex(r.hemi[2]);
    const aim = (l: THREE.DirectionalLight, [strength, colour, p]: Light3) => { l.intensity = strength; l.color.setHex(colour); l.position.set(p[0] * s, middle + p[1] * s, p[2] * s); l.target.position.set(0, middle, 0); };
    aim(key, r.key); aim(fill, r.fill); aim(rim, [r.rim[0], 0xffffff, r.rim[1]]);
    scene.environmentIntensity = r.env;
    (pool.material as THREE.MeshBasicMaterial).opacity = r.pool;
    renderer.toneMappingExposure = r.exp;
    const c = key.shadow.camera, half = Math.hypot(tall, reach) * 0.75;
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 0.01; c.far = s * 8;
    c.updateProjectionMatrix();
  };
  const fit = () => {
    const box = new THREE.Box3();
    if (specimen) {
      // (stood with the middle of its footprint on the pivot, so it turns about itself and fits whichever way it faces)
      specimen.position.set(0, 0, 0);
      box.setFromObject(specimen);
      if (!box.isEmpty()) { specimen.position.set(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2); box.translate(specimen.position); }
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    // (the ground line is the floor: what lies under it is buried and not fitted)
    tall = Math.max(0.05, box.max.y);
    reach = Math.max(0.05, Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)));
    middle = tall / 2;
    pool.scale.setScalar(Math.max(tall, reach) * 5.2);
    floor.scale.setScalar(Math.max(tall, reach) * 8);
    bounceFloor.scale.setScalar(Math.max(tall, reach) * 8);
    light();
    fx?.setScale(Math.max(tall, reach));
  };
  let range: number | null = null, eyeAt = 1.7;
  const place = () => {
    pivot.rotation.y = turn;
    if (range !== null) {
      // (from a set distance, at an eye's height: no nearer or further whatever the stage's shape, and never tilted)
      camera.position.set(0, eyeAt, range);
      camera.lookAt(0, middle, 0);
      camera.near = Math.max(0.02, range * 0.02); camera.far = range * 4 + reach * 8 + 50;
      camera.updateProjectionMatrix();
      return;
    }
    // (far enough to hold both the height and the widest reach, whichever way it is turned)
    const half = (FOV / 2) * (Math.PI / 180), aspect = camera.aspect || 1;
    const d = Math.max(tall / 2 / Math.tan(half), reach / Math.tan(half) / Math.min(1, aspect)) / FILL / zoom;
    camera.position.set(0, middle + Math.sin(tilt) * d, Math.cos(tilt) * d);
    camera.lookAt(0, middle, 0);
    camera.near = Math.max(0.01, d * 0.02); camera.far = d * 20;
    camera.updateProjectionMatrix();
  };

  let width = 0, height = 0;
  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    place();
    dirty = true;
  };

  // Pointer: drag turns and tilts, the wheel or a pinch zooms.
  let dragging = false, lastX = 0, lastY = 0;
  const pointers = new Map<number, [number, number]>();
  let pinch = 0;
  const down = (e: PointerEvent) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); dragging = pointers.size === 1; lastX = e.clientX; lastY = e.clientY; pinch = 0; canvas.style.cursor = 'grabbing'; };
  const move = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomTo = clamp(zoomTo * (d / pinch), 0.4, 8);
      pinch = d;
    } else if (dragging) {
      turnTo += (e.clientX - lastX) * 0.008;
      tiltTo = clamp(tiltTo + (e.clientY - lastY) * 0.005, -0.05, 1.3);
      lastX = e.clientX; lastY = e.clientY;
    }
    since = 0;
  };
  const up = (e: PointerEvent) => { pointers.delete(e.pointerId); dragging = false; pinch = 0; canvas.style.cursor = 'grab'; since = 0; };
  const wheel = (e: WheelEvent) => { e.preventDefault(); zoomTo = clamp(zoomTo * Math.exp(-e.deltaY * 0.0015), 0.4, 8); since = 0; };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });

  const frames = new Set<(dt: number, t: number) => void>();
  let raf = 0, last = 0, clock = 0, onScreen = true, lost = false, dirty = true, disposed = false;
  // (this renderer counts what it draws from one animation frame to the next; the stage draws when it has to, so
  // the count is started afresh for each of its own frames)
  renderer.info.autoReset = false;
  // (with no effects on, straight to the canvas. With some, through their pipeline, which counts its own frames;
  // `held` says the view stands still and the settled picture is wanted now, however many frames that takes)
  let fx: EffectPipeline | null = null, more = 0;
  const draw = (held = false) => { if (fx) { fx.render(held); return; } renderer.info.reset(); renderer.render(scene, camera); };
  const setEffects = (e: Effects | undefined) => {
    fx?.dispose();
    fx = anyEffect(e) ? createEffects(renderer, scene, camera, e!) : null;
    bouncing = !!fx?.effects.bounce; showBounceFloor();
    fx?.setScale(Math.max(tall, reach));
    dirty = true;
  };
  const tick = (ms: number) => {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.1, last ? (ms - last) / 1000 : 0.016);
    last = ms;
    clock += dt;
    resize();
    since += dt;
    if (idle && since > IDLE && !dragging) turnTo += TURN * dt;
    // (the water moves by itself, where motion is allowed)
    if (lighting === 'underwater' && caustics && !still && !motionOff()) { const s = Math.max(tall, reach), k = (5 * s) / 40; caustics.update(clock / k ** 0.5, 0, 0, 0, k); dirty = true; }
    const k = still ? 1 : damp(12, dt), was = turn + tilt * 7 + zoom * 13;
    turn += (turnTo - turn) * k; tilt += (tiltTo - tilt) * k; zoom += (zoomTo - zoom) * k;
    if (Math.abs(turn + tilt * 7 + zoom * 13 - was) > 1e-6) dirty = true;
    // (nothing changed: nothing drawn)
    // (with effects that gather over frames, a view that has stopped changing is drawn on until it has settled)
    if (dirty && !lost) { place(); draw(still); dirty = false; more = fx && !still ? fx.settle - 1 : 0; for (const fn of frames) fn(dt, clock); }
    else if (more > 0 && !lost) { more--; draw(); for (const fn of frames) fn(dt, clock); }
    schedule();
  };
  const schedule = () => { if (!raf && onScreen && !document.hidden && !disposed) raf = requestAnimationFrame(tick); };
  const watcher = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; last = 0; schedule(); }) : null;
  watcher?.observe(container);
  const visible = () => { last = 0; schedule(); };
  document.addEventListener('visibilitychange', visible);
  const sizer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { dirty = true; schedule(); }) : null;
  sizer?.observe(container);
  // (a graphics device that is lost does not come back to this renderer: the stage stops drawing, and its owner may make another)
  renderer.onDeviceLost = () => { lost = true; };
  const stopMotion = onMotionChange((off) => { if (off) idle = false; });
  fit();
  resize();
  setEffects(options.effects);
  schedule();

  return {
    canvas, scene, camera,
    setSpecimen(object, keepView = false) {
      if (specimen) pivot.remove(specimen);
      specimen = object;
      if (object) pivot.add(object);
      const z = zoomTo;
      fit();
      if (!keepView) { zoomTo = zoom = Math.max(0.2, options.zoom ?? 1); } else zoomTo = z;
      dirty = true;
      schedule();
    },
    setLighting(l) { lighting = l; light(); dirty = true; schedule(); },
    setView(v) {
      if (v.turn !== undefined) turnTo = v.turn;
      if (v.tilt !== undefined) tiltTo = clamp(v.tilt, -0.05, 1.3);
      if (v.zoom !== undefined) zoomTo = clamp(v.zoom, 0.2, 8);
      if (still || motionOff()) { turn = turnTo; tilt = tiltTo; zoom = zoomTo; }
      since = 0; dirty = true;
      schedule();
    },
    view: () => ({ turn: turnTo, tilt: tiltTo, zoom: zoomTo }),
    setRange(metres, eye = 1.7) { if (range === metres && eyeAt === eye) return; range = metres; eyeAt = eye; dirty = true; schedule(); },
    setGroundCut(on) { pivot.clippingPlanes = on ? [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)] : []; dirty = true; schedule(); },
    setEffects(e) { setEffects(e); schedule(); },
    effects: () => effectsOf(fx?.effects),
    setIdleTurn(on) { idle = on && !still && !motionOff(); since = IDLE; schedule(); },
    onFrame(fn) { frames.add(fn); return () => frames.delete(fn); },
    render() { resize(); turn = turnTo; tilt = tiltTo; zoom = zoomTo; place(); if (!lost) draw(true); dirty = false; more = 0; for (const fn of frames) fn(0, clock); },
    lookFrom(eye, at) {
      resize();
      pivot.rotation.y = 0;
      // (the specimen stands with the middle of its footprint on the pivot: the eye is given in its own space)
      const ox = specimen ? specimen.position.x : 0, oz = specimen ? specimen.position.z : 0;
      camera.position.set(eye[0] + ox, eye[1], eye[2] + oz);
      camera.lookAt(at[0] + ox, at[1], at[2] + oz);
      // (a wide view, as an eye in a passage has; the turning view's own is put back after)
      camera.near = 0.05; camera.far = 400; camera.fov = 68;
      camera.updateProjectionMatrix();
      // (a lamp carried at the eye: the stage's own lights stand outside the rock)
      const lamp = new THREE.PointLight(0xfff1dc, 5, 0, 1.4);
      lamp.position.set(eye[0] + ox, eye[1] + 0.2, eye[2] + oz);
      scene.add(lamp);
      if (!lost) draw(true);
      scene.remove(lamp);
      lamp.dispose();
      camera.fov = FOV;
      dirty = true;
    },
    stats: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.drawCalls }),
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      watcher?.disconnect(); sizer?.disconnect(); stopMotion();
      document.removeEventListener('visibilitychange', visible);
      scene.environment?.dispose();
      poolTex.dispose(); caustics?.dispose(); fx?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
