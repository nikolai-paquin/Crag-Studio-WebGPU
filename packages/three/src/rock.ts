// A built rock as three.js objects: one mesh per level of detail, each with its own baked maps (colour, normal,
// occlusion and roughness), or, for a preview, one mesh coloured at its vertices. three.js is the user's own copy.
import * as THREE from 'three/webgpu';
import type { Level, Rock } from '@crag/core';
import { disposeObject } from './dispose';
import { glassOf, litMaterial, type Glass } from './ice';
import type { Foot } from './foot';
import type { LoadedRock } from './load';
import { closeUp, texelOf, type DetailOptions } from './detail';

/** What a rock's meshes show: lit as in a game, or one of its maps laid bare, for judging the bake. */
export const SHOWS = ['lit', 'colour', 'normal', 'data', 'height'] as const;
export type Show = (typeof SHOWS)[number];

export interface RockObject extends THREE.Group {
  /** How many levels of detail it has (1 for a preview). */
  readonly levelCount: number;
  /** Shows one level (0 the fullest), or 'auto' to choose by distance from the camera. */
  setLevel(level: number | 'auto'): void;
  setShow(show: Show): void;
  setWireframe(on: boolean): void;
  /**
   * Wet or dry at run time, with no second build: 0 is dry (the maps as baked), 1 is soaked. Wet rock is darker and
   * glossier, so the lit material's colour is multiplied down (to 0.55 at 1) and its roughness pulled down (to 0.3 of
   * its dry value at 1), smoothly between. Only the lit view changes, and it is kept when `setShow` swaps views.
   * Set it on top of a recipe's own `surface.wet`, which is baked into the maps. 0 restores the dry look exactly.
   */
  setWet(amount: number): void;
  /** Triangles in the level now drawn. */
  triangles(): number;
  /** Frees its geometries, materials and textures. */
  dispose(): void;
}

const texture = (data: Uint8Array, size: number, srgb: boolean) => {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
};
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A level's mesh and its looks. With `glass` (a clear rock) the lit look lets light through; the preview, coloured at
 * its vertices, stays opaque. */
function meshOf(level: Level, glass?: Glass, detail?: DetailOptions | false): { mesh: THREE.Mesh; looks: Record<Show, THREE.Material> } {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(level.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(level.normals, 3));
  g.setIndex(new THREE.BufferAttribute(level.indices, 1));
  let lit: THREE.MeshStandardNodeMaterial;
  const looks = {} as Record<Show, THREE.Material>;
  if (level.maps) {
    g.setAttribute('uv', new THREE.BufferAttribute(level.uvs, 2));
    g.setAttribute('tangent', new THREE.BufferAttribute(level.tangents, 4));
    const m = level.maps, colour = texture(m.colour, m.size, true), normal = texture(m.normal, m.size, false), orm = texture(m.orm, m.size, false), height = texture(m.height, m.size, false);
    // (occlusion in red, roughness in green, metalness in blue: three reads each from its own channel of the one picture)
    lit = litMaterial({ map: colour, normalMap: normal, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 }, glass);
    // (relief and grain for when the eye is close: detail.ts)
    if (detail !== false) closeUp(lit, { height, heightRange: m.heightRange, colour, normal, orm, size: m.size, texel: texelOf(level.positions, level.uvs, level.indices, m.size) }, detail);
    looks.colour = new THREE.MeshBasicNodeMaterial({ map: colour, toneMapped: false });
    looks.normal = new THREE.MeshBasicNodeMaterial({ map: normal, toneMapped: false });
    looks.data = new THREE.MeshBasicNodeMaterial({ map: orm, toneMapped: false });
    looks.height = new THREE.MeshBasicNodeMaterial({ map: height, toneMapped: false });
  } else {
    const c = level.colours ?? new Uint8Array(level.positions.length).fill(150), linear = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) linear[i] = srgbToLinear(c[i] / 255);
    g.setAttribute('color', new THREE.BufferAttribute(linear, 3));
    lit = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    looks.colour = looks.normal = looks.data = looks.height = new THREE.MeshBasicNodeMaterial({ vertexColors: true, toneMapped: false });
  }
  looks.lit = lit;
  const mesh = new THREE.Mesh(g, lit);
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, looks };
}

/** Sets a lit material wet by `amount` (0 to 1, clamped): darker colour, lower roughness. `dry` is its roughness as built. */
export function wetten(material: THREE.MeshStandardNodeMaterial, dry: number, amount: number) {
  const w = Math.min(1, Math.max(0, Number.isFinite(amount) ? amount : 0));
  material.color.setScalar(1 - 0.45 * w);
  material.roughness = dry * (1 - 0.7 * w);
}

/** How a built rock is drawn. */
export interface RockOptions {
  /** Detail close to the eye on the two fullest levels, relief and grain (detail.ts): on unless false, or with its strengths given. */
  detail?: DetailOptions | false;
}

/** The three.js objects for a built rock. Levels switch by distance until setLevel() names one. */
export function createRock(rock: Rock, options: RockOptions = {}): RockObject {
  const group = new THREE.Group() as RockObject;
  group.name = rock.id;
  const parts: { lod: THREE.LOD; levels: { mesh: THREE.Mesh; looks: Record<Show, THREE.Material> }[]; span: number }[] = [];
  let chosen: number | 'auto' = 'auto';
  for (const piece of rock.pieces) {
    const glass = glassOf(rock.clear, piece.bounds), lod = new THREE.LOD(), levels = piece.levels.map((l, i) => meshOf(l, glass, i < 2 ? options.detail : false));
    const span = Math.hypot(piece.bounds.max[0] - piece.bounds.min[0], piece.bounds.max[1] - piece.bounds.min[1], piece.bounds.max[2] - piece.bounds.min[2]);
    // (each level takes over where it covers about half as much of the screen as the one before)
    levels.forEach((l, i) => lod.addLevel(l.mesh, i === 0 ? 0 : span * 6 * 2.2 ** (i - 1)));
    lod.name = piece.name;
    group.add(lod);
    parts.push({ lod, levels, span });
  }
  const apply = () => {
    for (const p of parts) {
      p.lod.autoUpdate = chosen === 'auto';
      if (chosen !== 'auto') p.levels.forEach((l, i) => { l.mesh.visible = i === Math.min(chosen as number, p.levels.length - 1); });
    }
  };
  Object.defineProperty(group, 'levelCount', { value: Math.max(1, ...parts.map((p) => p.levels.length)) });
  group.setLevel = (level) => { chosen = level; apply(); };
  group.setShow = (show) => { for (const p of parts) for (const l of p.levels) { const w = (l.mesh.material as THREE.MeshStandardNodeMaterial).wireframe; l.mesh.material = l.looks[show]; (l.mesh.material as THREE.MeshStandardNodeMaterial).wireframe = w; } };
  group.setWireframe = (on) => { for (const p of parts) for (const l of p.levels) for (const m of Object.values(l.looks)) (m as THREE.MeshStandardNodeMaterial).wireframe = on; };
  // (the lit material's roughness as built, kept so that wet 0 gives it back exactly)
  const dryRough = new Map<THREE.Material, number>();
  for (const p of parts) for (const l of p.levels) dryRough.set(l.looks.lit, (l.looks.lit as THREE.MeshStandardNodeMaterial).roughness);
  group.setWet = (amount) => { for (const [m, r] of dryRough) wetten(m as THREE.MeshStandardNodeMaterial, r, amount); };
  group.triangles = () => parts.reduce((sum, p) => sum + p.levels.reduce((s, l) => s + (l.mesh.visible ? (l.mesh.geometry.index?.count ?? 0) / 3 : 0), 0), 0);
  group.dispose = () => {
    for (const p of parts) for (const l of p.levels) { l.mesh.geometry.dispose(); for (const m of new Set(Object.values(l.looks))) { for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose(); m.dispose(); } }
    disposeObject(group);
  };
  return group;
}

/** Several built pieces of one kit as one object, each moved along x to `xs[i]` (and along z to `zs[i]` and up to
 * `ys[i]`, for a cave's pieces, which join end to end and may climb): a row of walls or a length of passage, for looking at how they join. It answers as one rock does (levels, maps laid bare, wireframe). */
export function createKit(rocks: readonly Rock[], xs: readonly number[], zs: readonly number[] = [], ys: readonly number[] = []): RockObject {
  const group = new THREE.Group() as RockObject, parts = rocks.map((r) => createRock(r));
  group.name = `${rocks[0]?.id ?? 'kit'} kit`;
  parts.forEach((p, i) => { p.position.x = xs[i] ?? 0; p.position.z = zs[i] ?? 0; p.position.y = ys[i] ?? 0; group.add(p); });
  Object.defineProperty(group, 'levelCount', { value: Math.max(1, ...parts.map((p) => p.levelCount)) });
  group.setLevel = (level) => { for (const p of parts) p.setLevel(level); };
  group.setShow = (show) => { for (const p of parts) p.setShow(show); };
  group.setWireframe = (on) => { for (const p of parts) p.setWireframe(on); };
  group.setWet = (amount) => { for (const p of parts) p.setWet(amount); };
  group.triangles = () => parts.reduce((sum, p) => sum + p.triangles(), 0);
  group.dispose = () => { for (const p of parts) p.dispose(); disposeObject(group); };
  return group;
}

/** Where one copy of a piece stands: its position, its turn about the upright (radians) and its scale along its own three axes. */
export interface Place { x: number; y: number; z: number; turn: number; scale: readonly [number, number, number] }

/** The first piece of a rock, built here or loaded from a GLB, as what a stand needs of it: each level's geometry
 * and lit material, the piece's span (its box's diagonal, metres), and a way to free them. */
export function levelsOf(rock: Rock | LoadedRock): { levels: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardNodeMaterial }[]; span: number; owned: () => void } {
  const piece = rock.pieces[0], b = piece.bounds, span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  if ('source' in rock) return { levels: rock.pieces[0].levels.map((l) => ({ geometry: l.geometry, material: l.material })), span, owned: () => rock.dispose() };
  const glass = glassOf(rock.clear, piece.bounds), made = rock.pieces[0].levels.map((l) => meshOf(l, glass));
  return {
    levels: made.map((l) => ({ geometry: l.mesh.geometry, material: l.looks.lit as THREE.MeshStandardNodeMaterial })), span,
    owned: () => { for (const l of made) { l.mesh.geometry.dispose(); for (const m of new Set(Object.values(l.looks))) { for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose(); m.dispose(); } } },
  };
}

/**
 * Many copies of one rock, stood about a land: each its own object with its levels of detail, all sharing the
 * rock's geometry, materials and maps. The rock is one built here or one loaded from a GLB (its first piece).
 * `places` gives each copy's position, turn about the upright and scale.
 * `dress`, if given, is handed each level's material once before it is used, for a scene that lights its own way
 * (a land's shadow, say) to lay that on it (see lay() in layers.ts). `foot`, if given, fades the land's ground onto each piece where it meets
 * the land (see createFoot()); the group is taken to lie in the land's own space.
 * This makes one object, and so one draw call or more, for every copy: right for a few pieces looked at closely.
 * For a land's worth of rock use standMany(), which draws all the copies of a level in one call.
 */
export function standRock(rock: Rock | LoadedRock, places: readonly Place[], dress?: (material: THREE.MeshStandardNodeMaterial) => void, foot?: Foot): THREE.Group & { dispose(): void } {
  const group = new THREE.Group() as THREE.Group & { dispose(): void };
  group.name = `${rock.id} stood`;
  const { levels, span, owned } = levelsOf(rock);
  if (dress) for (const l of levels) dress(l.material);
  if (foot) for (const l of levels) foot.install(l.material);
  // (the blend reads each fragment's place on the land: kept right if the land, and this group in it, is moved)
  const sync = () => { foot!.toLand.copy(group.matrixWorld).invert(); };
  for (const p of places) {
    const lod = new THREE.LOD(), size = span * Math.max(p.scale[0], p.scale[1], p.scale[2]);
    levels.forEach((l, i) => { const m = new THREE.Mesh(l.geometry, l.material); m.castShadow = m.receiveShadow = true; if (foot) m.onBeforeRender = sync; lod.addLevel(m, i === 0 ? 0 : size * 6 * 2.2 ** (i - 1)); });
    lod.position.set(p.x, p.y, p.z);
    lod.rotation.y = p.turn;
    lod.scale.set(p.scale[0], p.scale[1], p.scale[2]);
    lod.updateMatrix();
    group.add(lod);
  }
  group.dispose = () => { owned(); disposeObject(group); };
  return group;
}
