// Many copies of one piece of rock, drawn as a game must draw them: one draw call for each level of detail, however
// many copies stand, each copy's level chosen afresh every frame by how far it is from the eye.
//
// Three things keep the choosing from being seen:
//  - where one level hands over to the next, a copy is drawn at both for a stretch, each keeping the pixels the other
//    leaves out (a screen-door dither), so one fades into the other and nothing swaps;
//  - a copy out of sight is not drawn, but one near enough for its shadow to fall into view is still drawn into the
//    shadow map, so shadows do not come and go as the eye turns;
//  - the lists are made afresh each frame from where each copy stands, so nothing depends on the path walked.
//
// The design is the owner's own, from the island built with this tool's rock ("Island test with my assets",
// src/levels.ts, same author): written there because standRock() makes one object for every copy.
import * as THREE from 'three/webgpu';
import { atomicAdd, atomicStore, attribute, clamp, Discard, dot, float, Fn, fract, If, instancedArray, instanceIndex, length, screenCoordinate, select, storage, uint, uniform, uniformArray, vec2, vec4, mat4 } from 'three/tsl';
import { lay, type N } from './layers';
import type { Rock } from '@crag/core';
import type { LoadedRock } from './load';
import { levelsOf, type Place } from './rock';
import type { Foot } from './foot';

export interface ManyOptions {
  /** A copy nearer than this, metres, is drawn into the shadow map even when out of sight (default 80). */
  always?: number;
  /** How wide a hand-over between two levels is, as a share of the distance it happens at (default 0.2). */
  band?: number;
  /** Beyond this, metres, a copy is not drawn at all (default: never left out). */
  far?: number;
  /** Where each level hands over to the next, metres from the eye, nearest first: one fewer than the levels. The
   * default is the piece's span times 6, 13, 29: each level takes over where it covers about half as much of the
   * screen as the one before, as standRock() has it. */
  until?: readonly number[];
  /** Handed each level's material once before it is used, for a scene that lights its own way. */
  dress?: (material: THREE.MeshStandardNodeMaterial) => void;
  /** Fades the land's ground onto each copy where it meets the land (see createFoot()). */
  foot?: Foot;
  /** The renderer that draws the scene. With it, each copy's level is chosen on the graphics card and not by the
   * page: a compute pass tests every copy against the view, picks its level and its fade, and writes each level's
   * list and how many it holds straight into that level's draw. The page then does no work for each copy, which
   * is what lets tens of thousands stand. The picture is the same; see drawn() for the one difference. */
  compute?: THREE.WebGPURenderer;
}

export interface Many {
  /** Add this to the scene. The copies' places are in its space. */
  readonly group: THREE.Group;
  readonly copies: number;
  /** Chooses each copy's level for a camera. Call once a frame before drawing. */
  update(camera: THREE.Camera): void;
  /** How many copies each level drew at the last update (a copy part way through a hand-over counts in both).
   * Where the graphics card does the choosing (`compute`), the numbers are read back from it now and then, so they
   * are a few frames old, and they count the near copies out of sight that are kept for their shadows. */
  drawn(): number[];
  /** Frees the instanced meshes. With `all`, the piece's geometry, materials and maps too (leave it out where
   * another object draws the same rock). */
  dispose(all?: boolean): void;
}

/** Makes a material leave out a share of its pixels by each copy's `aFade`: 1 and over draws all of it; under 1,
 * that share; below zero, the share a copy fading the other way leaves out. */
export function fading(material: THREE.MeshStandardNodeMaterial) {
  lay(material, 'crag-fade', {
    colour: (rgb, builder) => {
      // (only a mesh with a fade for each copy has one: the same material on a plain mesh, as standRock() uses it, draws whole)
      const placed = builder.object?.instanceMatrix, onCard = !!placed?.isStorageInstancedBufferAttribute && builder.object.userData.cragFadeInMatrix;
      if (!onCard && !builder.geometry?.hasAttribute?.('aFade')) return rgb;
      // (the pattern is interleaved gradient noise: J. Jimenez, "Next generation post processing in Call of Duty:
      // Advanced Warfare", SIGGRAPH 2014 course notes. It is even at any share and has no visible grain of its own.)
      // (where the graphics card does the choosing, a copy's fade is the last number of its matrix, which the
      // placing of its corners does not read: see onCard() below)
      const fade: N = onCard ? (storage(placed, 'mat4', placed.count) as N).element(instanceIndex).mul(vec4(0, 0, 0, 1)).w.toVarying() : attribute('aFade', 'float'), door: N = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
      Discard(select(fade.lessThan(0), fade.negate().lessThan(door.oneMinus()), fade.lessThan(door)));
      return rgb;
    },
  });
}

const sphere = new THREE.Sphere(), frustum = new THREE.Frustum(), view = new THREE.Matrix4(), eye = new THREE.Vector3(), toLocal = new THREE.Matrix4();

/**
 * Stands many copies of one piece: a rock built here, or one loaded from a GLB (its first piece). `places` gives
 * each copy's position, turn about the upright and scale, in the group's own space.
 */
export function standMany(rock: Rock | LoadedRock, places: readonly Place[], options: ManyOptions = {}): Many {
  const { levels, span, owned } = levelsOf(rock), n = places.length, last = levels.length - 1;
  const always = options.always ?? 80, band = options.band ?? 0.2, far = options.far ?? Infinity;
  const group = new THREE.Group();
  group.name = `${rock.id} stood`;
  // Each copy's matrix, and the size of the ball that holds it.
  const matrices = new Float32Array(n * 16), radii = new Float32Array(n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
  let widest = 1;
  places.forEach((p, i) => {
    m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.turn), size.set(p.scale[0], p.scale[1], p.scale[2]));
    m.toArray(matrices, i * 16);
    const s = Math.max(p.scale[0], p.scale[1], p.scale[2]);
    radii[i] = 0.5 * span * s;
    widest = Math.max(widest, s);
  });
  const until = levels.map((_, k) => (k < last ? options.until?.[k] ?? span * 6 * 2.2 ** k : Infinity));
  if (options.compute) return onCard(options.compute, rock.id, levels, group, matrices, radii, until, { always, band, far }, options, owned);
  const fades = levels.map(() => new THREE.InstancedBufferAttribute(new Float32Array(n).fill(2), 1));
  const lists = levels.map(() => ({ seen: [] as number[], fade: [] as number[], unseen: [] as number[] })), counts = levels.map(() => 0);
  const sync = () => { options.foot!.toLand.copy(group.matrixWorld).invert(); };
  const meshes = levels.map((l, k) => {
    if (options.dress) options.dress(l.material);
    if (options.foot) options.foot.install(l.material);
    fading(l.material);
    // (the level's own geometry is shared with whatever else draws this rock; the fade is each stand's own)
    const geometry = l.geometry.clone();
    geometry.setAttribute('aFade', fades[k]);
    const mesh = new THREE.InstancedMesh(geometry, l.material, n);
    mesh.name = `${rock.id}-level-${k}`;
    // (three would cull by one ball round all the copies; each copy is culled here by itself)
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    // (into the shadow map go the near copies out of sight too: they are listed after the seen ones)
    mesh.userData.all = 0;
    mesh.onBeforeShadow = () => { mesh.userData.seen = mesh.count; mesh.count = mesh.userData.all; };
    mesh.onAfterShadow = () => { mesh.count = mesh.userData.seen; };
    if (options.foot) mesh.onBeforeRender = sync;
    group.add(mesh);
    return mesh;
  });
  return {
    group, copies: n,
    drawn: () => counts.slice(),
    update(camera) {
      group.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      // (the eye and what it sees, in the group's own space, where the copies' places are)
      toLocal.copy(group.matrixWorld).invert();
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal);
      // (the camera knows which way its renderer measures depth; the planes are cut by that)
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld), (camera as THREE.PerspectiveCamera).coordinateSystem);
      for (const l of lists) { l.seen.length = 0; l.fade.length = 0; l.unseen.length = 0; }
      for (let i = 0; i < n; i++) {
        const x = matrices[i * 16 + 12], y = matrices[i * 16 + 13], z = matrices[i * 16 + 14], r = radii[i];
        const dx = x - eye.x, dy = y + r - eye.y, dz = z - eye.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > far) continue;
        let k = 0;
        while (k < last && d > until[k]) k++;
        let seen = true;
        if (d > r) { sphere.center.set(x, y + r, z); sphere.radius = 1.2 * r; seen = frustum.intersectsSphere(sphere); }
        if (!seen) { if (d < always) lists[k].unseen.push(i); continue; }
        // (how far through the hand-over to the next level this copy is: 0 before it, 1 at the line)
        const wide = until[k] * band, through = k < last ? Math.min(1, Math.max(0, (d - (until[k] - wide)) / wide)) : 0;
        lists[k].seen.push(i); lists[k].fade.push(through > 0 ? 1 - through : 2);
        if (through > 0) { lists[k + 1].seen.push(i); lists[k + 1].fade.push(-through); }
      }
      lists.forEach((list, k) => {
        const seen = list.seen.length, all = seen + list.unseen.length, mesh = meshes[k], out = mesh.instanceMatrix.array as Float32Array, fade = fades[k].array as Float32Array;
        for (let j = 0; j < seen; j++) { out.set(matrices.subarray(list.seen[j] * 16, list.seen[j] * 16 + 16), j * 16); fade[j] = list.fade[j]; }
        for (let j = 0; j < list.unseen.length; j++) { out.set(matrices.subarray(list.unseen[j] * 16, list.unseen[j] * 16 + 16), (seen + j) * 16); fade[seen + j] = 2; }
        counts[k] = seen;
        mesh.count = seen; mesh.userData.all = all; mesh.visible = all > 0;
        mesh.instanceMatrix.needsUpdate = true; fades[k].needsUpdate = true;
      });
    },
    dispose(all = false) {
      for (const mesh of meshes) { mesh.geometry.dispose(); mesh.dispose(); }
      group.removeFromParent();
      if (all) owned();
    },
  };
}

type Level = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardNodeMaterial };

/** standMany() with the choosing done on the graphics card. What the page did for each copy every frame (above) is
 * one compute pass here: the same test against the view, the same level by distance, the same fade through a
 * hand-over. Each level is still one instanced mesh and one draw call; its copies' matrices and fades are buffers
 * the pass fills, and the number of copies is the draw's own argument, which the pass counts up (an indirect draw).
 * A copy's fade is kept in the last number of its matrix (a matrix that places a thing has a spare 1 there, which
 * three does not read when it places the corners): a pass may write to eight buffers at most, and a buffer of
 * fades for each level besides would be too many.
 * A near copy out of sight is kept in its level's list, whole, so that its shadow still falls into view: it costs
 * its corners being worked out and thrown away, which is little for the few there are. */
function onCard(renderer: THREE.WebGPURenderer, id: string, levels: Level[], group: THREE.Group, matrices: Float32Array, radii: Float32Array, until: number[], o: { always: number; band: number; far: number }, options: ManyOptions, owned: () => void): Many {
  const n = radii.length, L = levels.length, last = L - 1;
  // Every copy's matrix, and where the ball that holds it is (its middle and its size), as the pass reads them.
  const where = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { where[i * 4] = matrices[i * 16 + 12]; where[i * 4 + 1] = matrices[i * 16 + 13] + radii[i]; where[i * 4 + 2] = matrices[i * 16 + 14]; where[i * 4 + 3] = radii[i]; }
  const all = new THREE.StorageInstancedBufferAttribute(matrices, 16), allNode: N = storage(all, 'mat4', n), whereNode: N = instancedArray(where, 'vec4');
  // Each level's draw arguments: how many indices, how many copies (counted up by the pass), and three noughts.
  const args = new THREE.IndirectStorageBufferAttribute(new Uint32Array(L * 5), 5), counted: N = storage(args, 'uint', L * 5).toAtomic();
  const sync = () => { options.foot!.toLand.copy(group.matrixWorld).invert(); };
  const made = levels.map((l, k) => {
    if (options.dress) options.dress(l.material);
    if (options.foot) options.foot.install(l.material);
    fading(l.material);
    const geometry = l.geometry.clone(), placed = new THREE.StorageInstancedBufferAttribute(new Float32Array(n * 16), 16);
    (args.array as Uint32Array)[k * 5] = geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
    geometry.setIndirect(args, k * 20);
    const mesh = new THREE.InstancedMesh(geometry, l.material, n);
    mesh.instanceMatrix.dispose(); mesh.instanceMatrix = placed;
    mesh.name = `${id}-level-${k}`;
    mesh.userData.cragFadeInMatrix = true;
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    if (options.foot) mesh.onBeforeRender = sync;
    group.add(mesh);
    return { mesh, geometry, placed, placedNode: storage(placed, 'mat4', n) as N };
  });
  const planes = Array.from({ length: 6 }, () => new THREE.Vector4()), planesNode: N = uniformArray(planes), eyeNode: N = uniform(new THREE.Vector3());
  const far = Number.isFinite(o.far) ? o.far : 1e30;
  const reset = (Fn(() => { atomicStore(counted.element(instanceIndex.mul(5).add(1)), uint(0)); }) as N)().compute(L);
  const choose = (Fn(() => {
    const ball: N = whereNode.element(instanceIndex), r: N = ball.w, d: N = length(ball.xyz.sub(eyeNode));
    If(d.lessThanEqual(far), () => {
      const seen: N = uint(1).toVar();
      If(d.greaterThan(r), () => { for (let p = 0; p < 6; p++) If(dot(planesNode.element(p).xyz, ball.xyz).add(planesNode.element(p).w).lessThan(r.mul(-1.2)), () => { seen.assign(0); }); });
      If(seen.equal(1).or(d.lessThan(o.always)), () => {
        const m: N = allNode.element(instanceIndex), column = (x: number, y: number, z: number, w: number): N => m.mul(vec4(x, y, z, w));
        const put = (k: number, fade: N) => { const slot: N = atomicAdd(counted.element(k * 5 + 1), uint(1)); made[k].placedNode.element(slot).assign(mat4(column(1, 0, 0, 0), column(0, 1, 0, 0), column(0, 0, 1, 0), vec4(column(0, 0, 0, 1).xyz, fade))); };
        // (level k: how far through the hand-over to the next this copy is, 0 before it and 1 at the line)
        const at = (k: number) => {
          if (k === last) { put(k, float(2)); return; }
          const wide = until[k] * o.band, through: N = clamp(d.sub(until[k] - wide).div(wide), 0, 1).toVar(), fading: N = seen.equal(1).and(through.greaterThan(0));
          put(k, select(fading, through.oneMinus(), float(2)));
          If(fading, () => { put(k + 1, through.negate()); });
        };
        let chain: N = null;
        for (let k = 0; k < L; k++) { const here = () => at(k); chain = k === 0 ? (L === 1 ? (here(), null) : If(d.lessThanEqual(until[0]), here)) : k === last ? chain.Else(here) : chain.ElseIf(d.lessThanEqual(until[k]), here); }
      });
    });
  }) as N)().compute(n);
  const counts = levels.map(() => 0);
  let asked = false, frames = 0;
  return {
    group, copies: n,
    drawn: () => counts.slice(),
    update(camera) {
      group.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      // (the eye and what it sees, in the group's own space, where the copies' places are)
      toLocal.copy(group.matrixWorld).invert();
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal);
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld), (camera as THREE.PerspectiveCamera).coordinateSystem);
      frustum.planes.forEach((p, i) => planes[i].set(p.normal.x, p.normal.y, p.normal.z, p.constant));
      eyeNode.value.copy(eye);
      renderer.compute(reset); renderer.compute(choose);
      // (how many each level drew is read back now and then, for whoever asks)
      if (!asked && frames++ % 20 === 0) { asked = true; renderer.getArrayBufferAsync(args).then((b) => { const a = new Uint32Array(b); for (let k = 0; k < L; k++) counts[k] = a[k * 5 + 1]; }, () => {}).finally(() => { asked = false; }); }
    },
    dispose(everything = false) {
      for (const m of made) { m.geometry.dispose(); m.mesh.dispose(); }
      all.dispose?.(); args.dispose?.();
      group.removeFromParent();
      if (everything) owned();
    },
  };
}
