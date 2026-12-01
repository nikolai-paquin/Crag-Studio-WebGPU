// Stone-covered ground for a game: a gravel lot, a shingle beach, a dry riverbed, a scree slope.
//
// Two things, made to be used together, both from one recipe's stones so they match:
//   createGroundMaterial()  a lit material from core's baked ground (buildGround()): it repeats over any area and
//                           carries every stone too small or too far to be worth a mesh, which is nearly all of them
//   createScatter()         real stones stood on that ground, but only round the eye: where each stands comes from
//                           a rule over a grid of cells, never a stored list, so the ground may be any size, and the
//                           number drawn has a cap, so a patch ten metres across and a beach two kilometres long
//                           cost the same
// A stone is drawn at a coarse level of detail (its third near the eye, its lowest beyond: a hundred triangles and
// then forty), every stone of one kind and level in one draw call. How far off a stone is drawn goes by its size:
// each is let go when it is a few pixels across, so pebbles go a few paces off and boulders a hundred metres off,
// and over the last third of its distance a stone thins away pixel by pixel where it stands (the dithered fade
// standMany() uses), so nothing is large when it goes and nothing moves as it goes.
import * as THREE from 'three/webgpu';
import { atomicAdd, atomicStore, Break, cameraPosition, dFdx, dFdy, dot, float, floor, Fn, fract, If, instanceIndex, length, Loop, mat4, max, mix, normalize, normalMap, normalWorldGeometry, positionWorld, pow, select, sin, smoothstep, storage, texture, uint, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { N } from './layers';
import type { Ground, Rock } from '@crag/core';
import type { LoadedRock } from './load';
import { fading } from './many';
import { levelsOf } from './rock';

export interface GroundMaterialOptions {
  /** How much the ground's tone varies over tens of metres, 0 to 1 (default 0.5): it keeps a repeated square from
   * reading as a pattern from far off. */
  vary?: number;
  /** Texture sharpness at a slant (default 8). */
  anisotropy?: number;
  /** How deep the stones stand, as a multiple of their true height (default 0.7; 0 for none: at the
   * full height a tall stone's side, seen from low down, is stretched into streaks). The ground is drawn
   * with depth: looking across it, a stone hides the gap behind it and the stones shift against one another as the
   * eye moves, though the land is a flat sheet. It is worked out only near the eye. */
  depth?: number;
  /** How far from the eye the depth is drawn, metres (default 35). */
  depthFar?: number;
  /** How strong the stones' shading is (default 1.3). */
  relief?: number;
  /** How large the patches are that the square is laid in, each with a throw of its own, in squares (default 1.3):
   * the ground never repeats, since no two patches show the same stones. */
  patches?: number;
  /** Wet ground: below this height, metres, the ground is dark and glossy as wet stones are, drying out over
   * `wetBand` metres above it (default 0.5). For the strip of a beach the last wave reached. */
  wetBelow?: number; wetBand?: number;
}

export interface GroundMaterial {
  material: THREE.MeshStandardNodeMaterial;
  /** The side of the square the maps cover, metres: a mesh's texture coordinates are its place in metres over this. */
  span: number;
  dispose(): void;
}

/**
 * A material from a baked stone ground. Give the mesh texture coordinates of (x / span, z / span), x and z its
 * place in the world: the depth is worked out from the direction of the eye over the ground, which takes the
 * squares to lie along the world's x and z.
 */
export function createGroundMaterial(ground: Ground, options: GroundMaterialOptions = {}): GroundMaterial {
  const tex = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, ground.size, ground.size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = options.anisotropy ?? 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
    return t;
  };
  const map = tex(ground.colour, true), normalTex = tex(ground.normal, false), orm = tex(ground.orm, false), heightMap = tex(ground.height, false);
  const relief = options.relief ?? 1.3, vary = options.vary ?? 0.5, depth = options.depth ?? 0.7, far = options.depthFar ?? 35;
  // (how far a texture coordinate moves for the whole height of the ground, when the eye looks along the ground at 45 degrees)
  const lift = (depth * ground.heightRange) / ground.span;
  // (a patch of the square is about this many squares across: small enough that no stretch of ground shows the same stones twice)
  const patches = options.patches ?? 1.3;
  // (the maps are also the material's own, as on any lit material, for whoever looks for them there; what is drawn
  // is the nodes below, which read them in their own way)
  const material = new THREE.MeshStandardNodeMaterial({ map, normalMap: normalTex, aoMap: orm, roughnessMap: orm, roughness: 1, metalness: 0 });
  // Two things are done to the plain repeated square.
  //
  // No repeat. A square repeated on a grid shows as a stamp from any distance. Here the ground is cut into
  // three-cornered patches (the corners of a grid of triangles), and at each corner the square is laid with a
  // throw of its own, so no two patches show the same stones; a place takes from the three corners of its
  // triangle (E. Heitz and F. Neyret, "High-performance by-example noise using a histogram-preserving blending
  // operator", Proceedings of the ACM on Computer Graphics and Interactive Techniques, 2018; M. S. Mikkelsen,
  // "Practical real-time hex-tiling", Journal of Computer Graphics Techniques, 2022). Where two patches meet they
  // are not cross-faded, which would show two sets of stones through each other: the higher stone wins, so the
  // stones of one patch lie among those of the next as stones do.
  //
  // Depth. The eye's ray is walked down through the ground's height a layer at a time until it is under the
  // surface, then the place between the last two layers is halved in on (the "parallax occlusion mapping" of
  // N. Tatarchuk, "Dynamic parallax occlusion mapping with approximate soft shadows", Symposium on Interactive 3D
  // Graphics and Games, 2006; the layered walk is from T. Kaneko and others, "Detailed shape representation with
  // parallax mapping", ICAT 2001). The walk reads the patch the place mostly lies in.
  const hash = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
  const thrown = (c: N): N => vec2(hash(c), hash(c.add(vec2(37.2, 91.7))));
  const noise = (p: N): N => { const i: N = floor(p), f0: N = fract(p), f: N = f0.mul(f0).mul(float(3).sub(f0.mul(2))); return mix(mix(hash(i), hash(i.add(vec2(1, 0))), f.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x), f.y); };
  // (every read is given the slope of the plain coordinate, since a throw or a shift would break the slope three works out for itself)
  const at0: N = uv(), gx: N = dFdx(at0), gy: N = dFdy(at0);
  const read = (t: THREE.Texture, at: N): N => (texture(t, at) as N).grad(gx, gy);
  // The triangle a place lies in: the grid is sheared so that its triangles are equal-sided, and the place's
  // three weights are how near it is to each corner.
  const sheared: N = vec2(at0.x.sub(at0.y.mul(0.57735027)), at0.y.mul(1.15470054)).mul(1 / patches);
  const cell: N = floor(sheared), f: N = sheared.sub(cell), third: N = float(1).sub(f.x).sub(f.y), upper: N = third.greaterThan(0);
  const c1 = select(upper, cell, cell.add(vec2(1, 1))), c2 = select(upper, cell.add(vec2(0, 1)), cell.add(vec2(1, 0))), c3 = select(upper, cell.add(vec2(1, 0)), cell.add(vec2(0, 1)));
  const w: N = select(upper, vec3(third, f.y, f.x), vec3(third.negate(), f.y.oneMinus(), f.x.oneMinus()));
  // (a pattern's lines must run on from patch to patch: along x a throw is a whole number of its ridges)
  const snap = (o: N): N => (ground.pitch > 0 ? vec2(floor(o.x.div(ground.pitch)).mul(ground.pitch), o.y) : o);
  const o1 = snap(thrown(c1)), o2 = snap(thrown(c2)), o3 = snap(thrown(c3));
  const place: N = positionWorld;
  const shift: N = depth > 0 ? Fn(() => {
    const out = vec2(0).toVar(), ex = gx.toVar(), ey = gy.toVar();
    const height = (at: N): N => (texture(heightMap, at) as N).grad(ex, ey).r;
    const toEye0 = cameraPosition.sub(place), away = length(toEye0), toEye = toEye0.div(away);
    const near = float(1).sub(smoothstep(0.6 * far, far, away));
    // (how steeply the eye looks down on the ground, by the land's own slope there, and the way along the ground toward the eye)
    const up = normalize(normalWorldGeometry), steep = dot(toEye, up), along = toEye.sub(up.mul(steep));
    // (the walk reads the patch whose corner is nearest)
    const mine = at0.add(select(w.x.greaterThanEqual(w.y).and(w.x.greaterThanEqual(w.z)), o1, select(w.y.greaterThanEqual(w.z), o2, o3))).toVar();
    If(near.greaterThan(0).and(steep.greaterThan(0.02)), () => {
      // (for the whole height; a ray nearly along the ground is held to a slope of one in two)
      const whole = along.xz.div(max(steep, 0.5)).mul(lift).mul(near).toVar();
      // (enough layers that a single stone is cut by several, and the place found between two is then halved in on six times)
      const dl = float(1).div(mix(56, 20, steep)).toVar(), level = float(1).toVar(), stride = whole.mul(dl).toVar(), at = mine.add(whole.mul(0.5)).toVar();
      const h = height(at).toVar();
      Loop(56, () => { If(level.lessThanEqual(h), () => { Break(); }); at.subAssign(stride); level.subAssign(dl); h.assign(height(at)); });
      const back = stride.mul(0.5).toVar(), part = dl.mul(0.5).toVar();
      Loop(6, () => { If(level.lessThanEqual(h), () => { at.addAssign(back); level.addAssign(part); }).Else(() => { at.subAssign(back); level.subAssign(part); }); h.assign(height(at)); back.mulAssign(0.5); part.mulAssign(0.5); });
      out.assign(at.sub(mine));
    });
    return out;
  })() : vec2(0);
  const u1 = at0.add(o1).add(shift), u2 = at0.add(o2).add(shift), u3 = at0.add(o3).add(shift);
  // (the higher stone wins: each patch's say is its nearness, raised so the joins are narrow, times how high its ground stands there)
  const high: N = vec3(read(heightMap, u1).r, read(heightMap, u2).r, read(heightMap, u3).r);
  const say0: N = w.mul(w).mul(w).mul(pow(high.add(0.08), vec3(6))), say: N = say0.div(say0.x.add(say0.y).add(say0.z));
  const blend = (t: THREE.Texture): N => read(t, u1).mul(say.x).add(read(t, u2).mul(say.y)).add(read(t, u3).mul(say.z));
  const colour = blend(map), data = blend(orm), normalT: N = normalize(blend(normalTex).xyz.mul(2).sub(1));
  let rgb: N = colour.rgb.mul(float(1).add(float(vary * 0.35).mul(noise(place.xz.div(23)).add(noise(place.xz.div(5.3)).mul(0.5)).sub(0.75))));
  let rough: N = data.g;
  if (options.wetBelow !== undefined) {
    const wet = float(1).sub(smoothstep(options.wetBelow, options.wetBelow + (options.wetBand ?? 0.5), place.y.add(noise(place.xz.div(1.7)).mul(0.12))));
    rgb = rgb.mul(float(1).sub(wet.mul(0.45))); rough = mix(rough, 0.22, wet.mul(0.85));
  }
  material.colorNode = vec4(rgb, 1);
  material.roughnessNode = rough;
  material.normalNode = normalMap(normalT.mul(0.5).add(0.5), vec2(relief, relief));
  material.aoNode = data.r.sub(1).mul(1.25).add(1);
  return { material, span: ground.span, dispose() { map.dispose(); normalTex.dispose(); orm.dispose(); heightMap.dispose(); material.dispose(); } };
}

export interface ScatterOptions {
  /** The furthest any stone is stood from the eye, metres (default 160). */
  radius?: number;
  /** How far off a stone is still drawn, in metres for each metre of its width (default 130): a stone is let go
   * when it is a few pixels across, whatever its size, so small stones go near the eye and boulders far from it,
   * and none is large on the screen when it goes. */
  reach?: number;
  /** Stones to a square metre, before `mask` (default 1.5). */
  density?: number;
  /** The most stones stood at once (default 8000): the cost is this, whatever the area. */
  most?: number;
  /** The ground's height at a place, metres (level ground at 0 if not given). */
  ground?: (x: number, z: number) => number;
  /** Where stones lie: the share of them kept at a place, 0 to 1 (everywhere, if not given). */
  mask?: (x: number, z: number) => number;
  /** How large stones are at a place, as a multiple of their built size (1 if not given): larger at the foot of a
   * scree, smaller up a beach. */
  size?: (x: number, z: number) => number;
  /** The least and most a stone's own size varies by lot, as multiples (default 0.6 and 1.4; more small than large). */
  least?: number; largest?: number;
  /** How far a stone is sunk in the ground, as a share of its height (default 0.25). */
  sink?: number;
  /** Which levels of detail to draw near and far (default 2 and 3), and how near a stone a metre wide must be to be
   * drawn at the nearer one, metres (default 30: so a stone 0.3 m wide changes at 9 m). */
  levels?: readonly [number, number]; near?: number;
  /** Whether the stones cast shadows (default false: at this size the baked ground's own shading does the work). */
  shadows?: boolean;
  seed?: number;
  /** The renderer that draws the scene. With it, the work done for each stone whenever the eye moves is done on
   * the graphics card and not by the page: a compute pass measures every stone that might be drawn against the
   * eye, lets go those beyond their own distance, picks each one's level and its fade, and writes each level's
   * list and how many it holds straight into that level's draw (as standMany() does with its own `compute`). The
   * same stones stand in the same places at the same levels. Three things differ: stones() and triangles() are
   * read back from the card, so they are a few frames old; every kind's two levels are drawn even when one holds
   * no stones (a draw of none); and the list of stones that might be drawn is still made by the page, each time
   * the eye has gone a cell's width, since `ground`, `mask` and `size` are the caller's own functions. */
  compute?: THREE.WebGPURenderer;
}

export interface Scatter {
  /** Add this to the scene. Stones are placed in its space. */
  readonly group: THREE.Group;
  /** Stands the stones round a camera. Call once a frame before drawing; it does its work only when the eye has moved. */
  update(camera: THREE.Camera): void;
  /** How many stones were stood at the last update, and their triangles. (With `compute` the numbers are read back
   * from the graphics card after each update that moved the stones, so they arrive a few frames late.) */
  stones(): number; triangles(): number;
  dispose(): void;
}

const lot = (i: number, j: number, k: number, seed: number) => { let h = (Math.imul(i | 0, 0x8da6b343) ^ Math.imul(j | 0, 0xd8163841) ^ Math.imul(k | 0, 0xcb1ab31f) ^ seed) | 0; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const eye = new THREE.Vector3(), toLocal = new THREE.Matrix4();
// Stones come in three sizes of lot: most are small, some middling, a few large. Each size has a grid of cells of
// its own, since the large are few and are stood much further off than the small.
const TIERS = [[0, 0.6], [0.6, 0.9], [0.9, 1]];

/** Stones stood round the eye on stone ground. `stones` are the different stones to stand (a set's pieces, say),
 * each a rock built here or loaded from a GLB. */
export function createScatter(stones: readonly (Rock | LoadedRock)[], options: ScatterOptions = {}): Scatter {
  const radius = options.radius ?? 160, reach = options.reach ?? 130, density = options.density ?? 1.5, most = options.most ?? 8000, sink = options.sink ?? 0.25, seed = options.seed ?? 1;
  const least = options.least ?? 0.6, largest = options.largest ?? 1.4, near = options.near ?? 30, want = options.levels ?? [2, 3];
  const ground = options.ground ?? (() => 0), mask = options.mask, sizeAt = options.size;
  const group = new THREE.Group();
  group.name = 'scatter';
  // Where the graphics card does the choosing (`compute`): every draw's arguments in one buffer, five numbers for
  // each kind's each level (how many indices, how many stones, which the pass counts up, and three noughts).
  const card = options.compute ?? null, K = stones.length;
  const args = card ? new THREE.IndirectStorageBufferAttribute(new Uint32Array(K * 2 * 5), 5) : null;
  const kinds = stones.map((rock, k) => {
    const { levels, owned } = levelsOf(rock), b = rock.pieces[0].bounds, tall = b.max[1], wide = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
    const meshes = [0, 1].map((slot) => {
      const l = levels[Math.min(levels.length - 1, want[slot])];
      // (each stone fades out by leaving out a share of its pixels, as standMany()'s copies do: the share is its own)
      fading(l.material);
      const geometry = l.geometry.clone(), fade = new THREE.InstancedBufferAttribute(new Float32Array(card ? 0 : most).fill(2), 1);
      const mesh = new THREE.InstancedMesh(geometry, l.material, most);
      let placed: THREE.StorageInstancedBufferAttribute | null = null;
      if (args) {
        // (the stones' matrices are a buffer the pass fills, each one's fade in its matrix's last number, as
        // standMany() keeps it; how many are drawn is the draw's own argument)
        placed = new THREE.StorageInstancedBufferAttribute(new Float32Array(most * 16), 16);
        mesh.instanceMatrix.dispose(); mesh.instanceMatrix = placed; mesh.userData.cragFadeInMatrix = true;
        (args.array as Uint32Array)[(k * 2 + slot) * 5] = geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
        geometry.setIndirect(args, (k * 2 + slot) * 20);
      } else { geometry.setAttribute('aFade', fade); mesh.count = 0; }
      mesh.frustumCulled = false; mesh.castShadow = options.shadows ?? false; mesh.receiveShadow = true;
      mesh.name = `${rock.id}-scatter-${slot}`;
      group.add(mesh);
      return { mesh, fade, placed, triangles: (l.geometry.getIndex()?.count ?? l.geometry.getAttribute('position').count) / 3 };
    });
    return { meshes, tall, wide, owned };
  });
  const widest = Math.max(...kinds.map((k) => k.wide)), sizeOf = (u: number) => least + (largest - least) * u * u * u;
  // Each tier: how far its largest stone is stood, its share of the stones, and a cell of its grid that holds a few.
  const tiers = TIERS.map(([from, to]) => { const far = sizeAt ? radius : Math.min(radius, reach * widest * sizeOf(to) * 1.5), d = density * (to - from), cell = Math.max(1, Math.min(24, Math.sqrt(6 / d))); const mid = Math.min(radius, reach * widest * sizeOf((from + to) / 2)) + 2 * cell; return { from, to, far, d, cell, per: d * cell * cell, holds: 3.1416 * mid * mid * d }; });
  // (if the rings would hold more than the cap, a share of the stones is left out everywhere, by lot, evenly)
  // (how many stones a tier holds within their own distances: its density over a ring as far as its middling stone is stood)
  const expected = tiers.reduce((n, t) => n + t.holds, 0), keep = expected > 0.85 * most ? (0.85 * most) / expected : 1, step = Math.min(...tiers.map((t) => t.cell));
  // The stones that might be drawn: x, y, z, scale, the cosine and sine of the turn, which kind, how far off it is
  // drawn. Made afresh when the eye has moved a cell's width from where they were last made.
  let cand = new Float32Array(0), candidates = 0, madeX = Infinity, madeZ = Infinity, lastX = Infinity, lastZ = Infinity, stood = 0, drawnTriangles = 0;
  const make = (ex: number, ez: number) => {
    const out: number[] = [];
    tiers.forEach((t, tier) => {
      // (each size has its own share of the cap, so the many small stones cannot use it all up before the large are reached)
      const room = out.length / 8 + Math.ceil((most * t.holds) / Math.max(expected, 1e-9));
      const far = t.far + step, c0 = Math.floor((ex - far) / t.cell), c1 = Math.floor((ex + far) / t.cell), r0 = Math.floor((ez - far) / t.cell), r1 = Math.floor((ez + far) / t.cell), s = seed + tier * 7919;
      for (let j = r0; j <= r1; j++) for (let i = c0; i <= c1; i++) {
        const cx = (i + 0.5) * t.cell - ex, cz = (j + 0.5) * t.cell - ez;
        if (cx * cx + cz * cz > (far + t.cell) * (far + t.cell)) continue;
        const count = Math.floor(t.per) + (lot(i, j, 0, s) < t.per - Math.floor(t.per) ? 1 : 0);
        for (let k = 0; k < count && out.length / 8 < Math.min(most, room); k++) {
          if (lot(i, j, 5 + k * 7, s) >= keep) continue;
          const x = (i + lot(i, j, 1 + k * 7, s)) * t.cell, z = (j + lot(i, j, 2 + k * 7, s)) * t.cell;
          if (mask && lot(i, j, 3 + k * 7, s) >= mask(x, z)) continue;
          const u = t.from + (t.to - t.from) * lot(i, j, 4 + k * 7, s), which = Math.floor(lot(i, j, 6 + k * 7, s) * kinds.length) % kinds.length, size = sizeOf(u) * (sizeAt ? sizeAt(x, z) : 1), turn = 6.2832 * lot(i, j, 7 + k * 7, s);
          // (a stone too small to be drawn from here is not kept at all: only those whose own distance reaches the
          // eye, or will within a cell's walk, count toward the cap)
          const own = Math.min(radius, reach * kinds[which].wide * size), ox = x - ex, oz = z - ez, limit = own + 2 * step;
          if (ox * ox + oz * oz > limit * limit) continue;
          out.push(x, ground(x, z) - sink * kinds[which].tall * size, z, size, Math.cos(turn), Math.sin(turn), which, own);
        }
      }
    });
    cand = Float32Array.from(out); candidates = out.length / 8; madeX = ex; madeZ = ez;
  };
  // The choosing on the graphics card. The stones that might be drawn are handed over as they are made (two sets of
  // four numbers each); what update() does below for each of them on the page is done here by a compute pass. A
  // pass may write to eight buffers at most and each kind of stone has two lists, so there is a pass for each kind,
  // which takes its own stones from the one list and leaves the rest.
  const chosen = card && args ? (() => {
    const list = new THREE.StorageInstancedBufferAttribute(new Float32Array(most * 8), 4), listNode: N = storage(list, 'vec4', most * 2);
    const counted: N = storage(args, 'uint', K * 2 * 5).toAtomic(), eyeNode: N = uniform(new THREE.Vector3()), held: N = uniform(0);
    const reset = (Fn(() => { atomicStore(counted.element(instanceIndex.mul(5).add(1)), uint(0)); }) as N)().compute(K * 2);
    const passes = kinds.map((kind, k) => {
      const lists = kind.meshes.map((l) => storage(l.placed!, 'mat4', most) as N);
      return (Fn(() => {
        If(instanceIndex.lessThan(held), () => {
          const a: N = listNode.element(instanceIndex.mul(2)), b: N = listNode.element(instanceIndex.mul(2).add(1));
          If(b.z.equal(k), () => {
            const d: N = length(a.xz.sub(eyeNode.xz)), far: N = b.w;
            If(d.lessThan(far), () => {
              // (the fade over the outer third of the stone's own distance, as on the page: 2 is whole)
              const through: N = far.sub(d).div(far.mul(0.35)), fade: N = select(through.greaterThanEqual(1), float(2), through), s: N = a.w, cs: N = b.x.mul(s), sn: N = b.y.mul(s);
              const put = (slot: number) => { const at: N = atomicAdd(counted.element((k * 2 + slot) * 5 + 1), uint(1)); lists[slot].element(at).assign(mat4(vec4(cs, 0, sn.negate(), 0), vec4(0, s, 0, 0), vec4(sn, 0, cs, 0), vec4(a.xyz, fade))); };
              If(d.lessThan(s.mul(near * kind.wide)), () => { put(0); }).Else(() => { put(1); });
            });
          });
        });
      }) as N)().compute(most);
    });
    let asked = false, again = false;
    // (how many each level drew is read back after the pass, for stones() and triangles())
    const count = () => {
      if (asked) { again = true; return; }
      asked = true;
      card.getArrayBufferAsync(args).then((buffer) => { const got = new Uint32Array(buffer); stood = 0; drawnTriangles = 0; kinds.forEach((kind, k) => kind.meshes.forEach((l, slot) => { const n = got[(k * 2 + slot) * 5 + 1]; stood += n; drawnTriangles += n * l.triangles; })); }, () => {}).finally(() => { asked = false; if (again) { again = false; count(); } });
    };
    return {
      made() { (list.array as Float32Array).set(cand); list.needsUpdate = true; held.value = candidates; },
      choose(x: number, z: number) { eyeNode.value.set(x, 0, z); card.compute([reset, ...passes]); count(); },
      dispose() { list.dispose?.(); args.dispose?.(); },
    };
  })() : null;
  return {
    group,
    update(camera) {
      group.updateWorldMatrix(true, false); camera.updateWorldMatrix(true, false);
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal.copy(group.matrixWorld).invert());
      if (Math.abs(eye.x - madeX) > step || Math.abs(eye.z - madeZ) > step) { make(eye.x, eye.z); chosen?.made(); }
      else if (Math.abs(eye.x - lastX) < 0.05 && Math.abs(eye.z - lastZ) < 0.05) return;
      lastX = eye.x; lastZ = eye.z;
      if (chosen) { chosen.choose(eye.x, eye.z); return; }
      const counts = kinds.map(() => [0, 0]);
      for (let c = 0; c < candidates; c++) {
        const o = c * 8, dx = cand[o] - eye.x, dz = cand[o + 2] - eye.z, d = Math.sqrt(dx * dx + dz * dz), far = cand[o + 7];
        if (d >= far) continue;
        // (over the outer third of its own distance a stone is drawn with fewer and fewer of its pixels: it thins
        // away where it stands, and is a few pixels across by then, so nothing is seen to move or to jump)
        const through = (far - d) / (0.35 * far), s = cand[o + 3], which = cand[o + 6], kind = kinds[which], slot = d < near * kind.wide * s ? 0 : 1, n = counts[which][slot]++, level = kind.meshes[slot];
        const m = level.mesh.instanceMatrix.array as Float32Array, at = n * 16, cs = cand[o + 4] * s, sn = cand[o + 5] * s;
        m[at] = cs; m[at + 1] = 0; m[at + 2] = -sn; m[at + 3] = 0; m[at + 4] = 0; m[at + 5] = s; m[at + 6] = 0; m[at + 7] = 0; m[at + 8] = sn; m[at + 9] = 0; m[at + 10] = cs; m[at + 11] = 0;
        m[at + 12] = cand[o]; m[at + 13] = cand[o + 1]; m[at + 14] = cand[o + 2]; m[at + 15] = 1;
        (level.fade.array as Float32Array)[n] = through >= 1 ? 2 : through;
      }
      stood = 0; drawnTriangles = 0;
      kinds.forEach((kind, k) => kind.meshes.forEach((l, slot) => { l.mesh.count = counts[k][slot]; l.mesh.visible = counts[k][slot] > 0; l.mesh.instanceMatrix.needsUpdate = true; l.fade.needsUpdate = true; stood += counts[k][slot]; drawnTriangles += counts[k][slot] * l.triangles; }));
    },
    stones: () => stood, triangles: () => drawnTriangles,
    dispose() { for (const kind of kinds) { for (const l of kind.meshes) { l.mesh.geometry.dispose(); l.mesh.dispose(); } kind.owned(); } chosen?.dispose(); group.removeFromParent(); },
  };
}
