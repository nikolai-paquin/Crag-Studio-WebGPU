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
import { attribute, Discard, dot, fract, screenCoordinate, select, vec2 } from 'three/tsl';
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
}

export interface Many {
  /** Add this to the scene. The copies' places are in its space. */
  readonly group: THREE.Group;
  readonly copies: number;
  /** Chooses each copy's level for a camera. Call once a frame before drawing. */
  update(camera: THREE.Camera): void;
  /** How many copies each level drew at the last update (a copy part way through a hand-over counts in both). */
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
      if (!builder.geometry?.hasAttribute?.('aFade')) return rgb;
      // (the pattern is interleaved gradient noise: J. Jimenez, "Next generation post processing in Call of Duty:
      // Advanced Warfare", SIGGRAPH 2014 course notes. It is even at any share and has no visible grain of its own.)
      const fade: N = attribute('aFade', 'float'), door: N = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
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
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld));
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
