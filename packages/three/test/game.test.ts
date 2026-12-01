import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { build, defaults, type Recipe } from '@crag/core';
import { exportGLB } from '@crag/export';
import { loadRock, standMany, standRock, type Place } from '../src/index';

// A small rock built once and written to a GLB, as the `crag` command writes one.
const recipe: Recipe = { ...defaults('boulder'), id: 'test-stone', name: 'Test stone', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 } };
const rock = build(recipe), written = await exportGLB(rock, recipe);
// (no picture decoder in Node: each picture stands in as four grey pixels, which is all the geometry's tests need)
const picture = async () => ({ data: new Uint8Array(16).fill(128), width: 2, height: 2 });

describe('loadRock', () => {
  it('reads the command\'s GLB back with the same levels of detail: the same triangles, the same points, the same box', async () => {
    const loaded = await loadRock(written.glb, { picture });
    expect(loaded).toMatchObject({ source: 'glb', id: 'test-stone', kind: 'boulder' });
    expect(loaded.pieces.length).toBe(1);
    const piece = loaded.pieces[0], built = rock.pieces[0];
    expect(piece.name).toBe(built.name);
    expect(piece.levels.map((l) => l.triangles)).toEqual(built.levels.map((l) => l.triangles));
    piece.levels.forEach((l, i) => {
      // (the file holds whole numbers: a point comes back within a tenth of a millimetre on this stone, a texture
      // coordinate within a hundred-thousandth, a normal within a ten-thousandth, a tangent within a hundredth)
      const near = (name: string, want: Float32Array, by: number) => { const got = l.geometry.getAttribute(name).array as Float32Array; let worst = 0; for (let n = 0; n < want.length; n++) worst = Math.max(worst, Math.abs(got[n] - want[n])); expect(got.length).toBe(want.length); expect(worst, name).toBeLessThan(by); };
      near('position', built.levels[i].positions, 1e-4); near('uv', built.levels[i].uvs, 1e-5); near('normal', built.levels[i].normals, 1e-4); near('tangent', built.levels[i].tangents, 1e-2);
      expect(Array.from(l.geometry.getIndex()!.array)).toEqual(Array.from(built.levels[i].indices));
      for (const name of ['normal', 'tangent']) expect(l.geometry.getAttribute(name).count).toBe(built.levels[i].positions.length / 3);
      // (a lit material with its three pictures, the occlusion, roughness and metalness all from one)
      expect(l.material.map && l.material.normalMap && l.material.aoMap).toBeTruthy();
      expect(l.material.roughnessMap).toBe(l.material.aoMap); expect(l.material.map!.colorSpace).toBe(THREE.SRGBColorSpace); expect(l.material.map!.flipY).toBe(false);
    });
    // (the loaded box is its fullest level's; the built one is of the mesh before it was simplified to that level)
    for (let a = 0; a < 3; a++) { expect(piece.bounds.min[a]).toBeCloseTo(built.bounds.min[a], 2); expect(piece.bounds.max[a]).toBeCloseTo(built.bounds.max[a], 2); }
    loaded.dispose();
    // (a file of plain floats, as written before whole numbers, still loads, to the very points built)
    const old = await loadRock((await exportGLB(rock, recipe, { floats: true })).glb, { picture });
    expect(Array.from(old.pieces[0].levels[0].geometry.getAttribute('position').array as Float32Array)).toEqual(Array.from(built.levels[0].positions));
    old.dispose();
  });
  it('takes the bytes as an ArrayBuffer too, and refuses what is not Crag\'s own GLB', async () => {
    const copy = written.glb.slice().buffer;
    expect((await loadRock(copy, { picture })).pieces[0].levels.length).toBe(4);
    await expect(loadRock(new Uint8Array(64), { picture })).rejects.toThrow(/glTF/);
    const other = written.glb.slice(), text = new TextDecoder().decode(other.subarray(20, 20 + new DataView(other.buffer).getUint32(12, true)));
    other.set(new TextEncoder().encode(text.replace('"generator":"crag","kind"', '"generator":"else","kind"')), 20);
    await expect(loadRock(other, { picture })).rejects.toThrow(/Crag/);
  });
});

describe('standMany', () => {
  // A hundred copies in a row along x, 10 m apart, and an eye at one end looking along the row.
  const places: Place[] = Array.from({ length: 100 }, (_, i) => ({ x: i * 10, y: 0, z: 0, turn: 0, scale: [1, 1, 1] }));
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 5000);
  const look = (x: number, toward: number) => { camera.position.set(x, 1.7, 0.5); camera.lookAt(x + toward, 1.7, 0.5); camera.updateMatrixWorld(true); camera.updateProjectionMatrix(); };
  it('draws every copy of a level in one mesh: as many meshes as levels, whatever the number of copies', async () => {
    const loaded = await loadRock(written.glb, { picture }), many = standMany(loaded, places, { until: [30, 100, 300] });
    expect(many.copies).toBe(100);
    expect(many.group.children.length).toBe(4);
    for (const mesh of many.group.children) expect((mesh as THREE.InstancedMesh).isInstancedMesh).toBe(true);
    // (where standRock() makes an object for every copy)
    expect(standRock(loaded, places).children.length).toBe(100);
    many.dispose(true);
  });
  it('chooses each copy\'s level by its distance, with a copy part way through a hand-over drawn at both', async () => {
    const loaded = await loadRock(written.glb, { picture }), many = standMany(loaded, places, { until: [30, 100, 300], band: 0.2, always: 0 });
    look(-5, 1);
    many.update(camera);
    const drawn = many.drawn(), meshes = many.group.children as THREE.InstancedMesh[];
    // (copies at 5, 15, 25 m are nearer than 30: level 0. Those from 24 m on are handing over, so in level 1 as well.)
    expect(drawn[0]).toBe(3);
    expect(drawn[1]).toBe(1 + 7);
    expect(drawn.reduce((a, b) => a + b)).toBeGreaterThan(100);
    expect(meshes.map((m) => m.count)).toEqual(drawn);
    // (a copy fully in its level has a fade of 2; one handing over, a share under 1 in the nearer level and the
    // same share, negative, in the further one)
    const fade = (k: number) => Array.from((meshes[k].geometry.getAttribute('aFade').array as Float32Array).subarray(0, drawn[k]));
    expect(fade(0).slice(0, 2)).toEqual([2, 2]);
    const share = fade(0)[2], other = fade(1)[0];
    expect(share).toBeGreaterThan(0); expect(share).toBeLessThan(1); expect(other).toBeCloseTo(-(1 - share), 5);
    many.dispose(true);
  });
  it('leaves out copies that are out of sight, but keeps the near ones for the shadow map', async () => {
    const loaded = await loadRock(written.glb, { picture }), many = standMany(loaded, places, { until: [30, 100, 300], always: 60 });
    // (the eye in the middle of the row, looking along it: half the copies are behind it)
    look(500, 1);
    many.update(camera);
    const meshes = many.group.children as THREE.InstancedMesh[], seen = many.drawn().reduce((a, b) => a + b), all = meshes.reduce((a, m) => a + (m.userData.all as number), 0);
    expect(seen).toBeLessThan(70);
    // (behind the eye and within 60 m: five or six copies more, listed after the seen ones for the shadow pass)
    expect(all - seen).toBeGreaterThanOrEqual(5); expect(all - seen).toBeLessThanOrEqual(7);
    // (for the shadow pass a mesh draws them all, and afterwards only what is seen again)
    const first = meshes.find((m) => (m.userData.all as number) > m.count)!, count = first.count;
    first.onBeforeShadow(null as never, null as never, null as never, null as never, null as never, null as never, null as never);
    expect(first.count).toBe(first.userData.all);
    first.onAfterShadow(null as never, null as never, null as never, null as never, null as never, null as never, null as never);
    expect(first.count).toBe(count);
    // (turned round, it is the other half that is seen)
    look(500, -1);
    many.update(camera);
    expect(many.drawn().reduce((a, b) => a + b)).toBeLessThan(70);
    // (and beyond `far` nothing is drawn at all)
    const near = standMany(loaded, places, { until: [30, 100, 300], far: 200, always: 0 });
    look(-5, 1);
    near.update(camera);
    expect(near.drawn().reduce((a, b) => a + b)).toBeLessThan(30);
    many.dispose(); near.dispose(true);
  });
  it('stands a rock built here as well as one loaded', () => {
    const many = standMany(rock, places.slice(0, 5));
    look(-5, 1);
    many.update(camera);
    expect(many.group.children.length).toBe(4);
    expect(many.drawn().reduce((a, b) => a + b)).toBeGreaterThanOrEqual(5);
    many.dispose(true);
  });
});

describe('what a game wants besides the mesh', () => {
  it('finds a collision shape and an average colour in the file', async () => {
    const piece = (await loadRock(written.glb, { picture })).pieces[0], built = rock.pieces[0];
    expect(piece.collision).toBeTruthy();
    expect(piece.collision!.box.min[1]).toBeCloseTo(built.bounds.min[1], 3);
    const corners = piece.collision!.hull.positions.length / 3;
    expect(corners).toBeGreaterThanOrEqual(8); expect(corners).toBeLessThanOrEqual(46);
    expect(piece.collision!.hull.indices.length % 3).toBe(0);
    expect(Math.max(...piece.collision!.hull.indices)).toBe(corners - 1);
    expect(piece.colour!.length).toBe(3);
    for (const c of piece.colour!) { expect(c).toBeGreaterThan(20); expect(c).toBeLessThan(235); }
  });
});

describe('createColumnField', () => {
  it('stands columns in a band behind a line, in one draw call, stepped down toward the front', async () => {
    const { createColumnField } = await import('../src/index');
    // (a line walked east with the faces to the right, south: the band lies north of it, at negative z)
    const field = createColumnField([[0, 0], [60, 0]], 'right', { depth: 5, width: 1, height: 8, colour: [87, 82, 76], seed: 3 });
    expect(field.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(field.columns).toBeGreaterThan(250); expect(field.columns).toBeLessThan(450);
    expect(field.triangles).toBe(field.columns * 18);
    expect(field.mesh.geometry.getAttribute('position').count).toBe(54);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let frontTops = 0, backTops = 0, front = 0, back = 0;
    for (let i = 0; i < field.columns; i++) {
      field.mesh.getMatrixAt(i, m); m.decompose(at, q, s);
      expect(at.z).toBeLessThanOrEqual(0.2); expect(at.z).toBeGreaterThanOrEqual(-5.2); expect(at.x).toBeGreaterThan(-6); expect(at.x).toBeLessThan(66);
      expect(at.y).toBe(-1);
      if (at.z > -1.5) { frontTops += s.y; front++; } else if (at.z < -3.5) { backTops += s.y; back++; }
    }
    expect(backTops / back).toBeGreaterThan(frontTops / front + 1);
    // (the same again from the same seed; fewer where places are left out; on the other side with 'left')
    expect(createColumnField([[0, 0], [60, 0]], 'right', { depth: 5, width: 1, height: 8, seed: 3 }).columns).toBe(field.columns);
    expect(createColumnField([[0, 0], [60, 0]], 'right', { depth: 5, width: 1, skip: (x) => x > 30 }).columns).toBeLessThan(0.6 * field.columns);
    const other = createColumnField([[0, 0], [60, 0]], 'left', { depth: 5, width: 1 });
    other.mesh.getMatrixAt(0, m); m.decompose(at, q, s);
    expect(at.z).toBeGreaterThanOrEqual(-0.2);
    field.dispose();
  });
});

describe('stone ground', () => {
  it('makes a repeating lit material from a baked ground', async () => {
    const { buildGround } = await import('@crag/core'), { createGroundMaterial } = await import('../src/index');
    const ground = buildGround(recipe, { size: 64 }), made = createGroundMaterial(ground);
    expect(made.span).toBe(ground.span);
    expect(made.material.map!.wrapS).toBe(THREE.RepeatWrapping); expect(made.material.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(made.material.normalMap && made.material.aoMap && made.material.roughnessMap).toBeTruthy();
    made.dispose();
  });
  it('stands stones only round the eye, never more than the cap, the same for the same eye, and moves with it', async () => {
    const { createScatter } = await import('../src/index');
    const scatter = createScatter([rock], { radius: 40, reach: 12, density: 2, most: 1500, ground: (x) => 0.1 * x, mask: (x) => (x > -1000 ? 1 : 0) });
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500), count = () => scatter.stones();
    camera.position.set(5, 2, 5); camera.updateMatrixWorld(true);
    scatter.update(camera);
    const first = count();
    expect(first).toBeGreaterThan(100); expect(first).toBeLessThanOrEqual(1500);
    // (with a cap far under what the ground would hold, no more than the cap are stood, thinned evenly, not cut off)
    const capped = createScatter([rock], { radius: 40, reach: 12, density: 2, most: 120 });
    capped.update(camera);
    expect(capped.stones()).toBeGreaterThan(30); expect(capped.stones()).toBeLessThanOrEqual(120);
    expect(scatter.triangles()).toBeGreaterThan(first * 4);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let worst = 0, drawCalls = 0, smallFar = 0, largeFar = 0, fading = 0;
    scatter.group.children.forEach((child) => { const mesh = child as THREE.InstancedMesh, fade = mesh.geometry.getAttribute('aFade'); if (mesh.count) drawCalls++; for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m); m.decompose(at, q, s);
      const d = Math.hypot(at.x - 5, at.z - 5); worst = Math.max(worst, d);
      expect(at.y).toBeLessThan(0.1 * at.x + 0.01);
      // (a stone is stood as far off as its size allows and no further: the small go near, the large far)
      if (s.x < 0.8) smallFar = Math.max(smallFar, d); else if (s.x > 1.2) largeFar = Math.max(largeFar, d);
      if (fade.getX(i) < 1) fading++;
    } });
    expect(worst).toBeLessThanOrEqual(40); expect(drawCalls).toBeLessThanOrEqual(2);
    expect(largeFar).toBeGreaterThan(1.3 * smallFar);
    // (some stones are part way through fading out, each drawn at its full size where it stands)
    expect(fading).toBeGreaterThan(0.05 * first); expect(fading).toBeLessThan(0.8 * first);
    // (the same eye, the same stones; an eye 200 m off, other stones, about as many)
    const other = createScatter([rock], { radius: 40, reach: 12, density: 2, most: 1500, ground: (x) => 0.1 * x });
    other.update(camera);
    expect(other.stones()).toBe(first);
    camera.position.set(205, 2, 5); camera.updateMatrixWorld(true);
    scatter.update(camera);
    expect(Math.abs(count() - first)).toBeLessThan(0.25 * first);
    // (and none where the mask says none)
    const none = createScatter([rock], { radius: 40, reach: 12, density: 2, mask: () => 0 });
    none.update(camera);
    expect(none.stones()).toBe(0);
  });
});
