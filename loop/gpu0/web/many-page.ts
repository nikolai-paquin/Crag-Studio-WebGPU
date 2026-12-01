// M0 trial P6 (throwaway): many copies of one boulder on a plain, drawn on WebGPU two ways.
//   ?way=cpu  as standMany() does today: each frame the page loops over every copy, tests it against the view,
//             picks its level by distance and writes its matrix into that level's instanced mesh.
//   ?way=gpu  a compute pass does the same test and choice for every copy on the graphics card, writes each
//             level's list of copies and how many there are straight into the draw's own arguments (an indirect
//             draw), so the page does no work per copy at all.
// Both use the same plain material, so the difference measured is the culling and level choice, not the shading.
import * as THREE from 'three/webgpu';
import { Fn, If, instanceIndex, instancedArray, storage, uniform, uniformArray, atomicAdd, atomicStore, uint, vec3, vec4, dot, length, sin, cos, positionGeometry, normalGeometry, transformNormalToView } from 'three/tsl';
import { build } from '@crag/core';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), way = q.get('way') ?? 'gpu', N = Number(q.get('n') ?? 10000), w = window as any;
try {
  const recipe = await (await fetch(`/@fs${__ROOT__}/rocks/boulder/amphibolite/recipe.json`)).json();
  const rock = build(recipe), piece = rock.pieces[0], b = piece.bounds, L = piece.levels.length;
  const span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  const canvas = document.createElement('canvas'); document.body.append(canvas);
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  if (!(renderer.backend as any).isWebGPUBackend) throw new Error('not WebGPU');
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false); renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 3000);
  scene.background = new THREE.Color('#b4c6d6');
  scene.add(new THREE.HemisphereLight('#dbe8f5', '#6b5d4c', 1.0));
  const sun = new THREE.DirectionalLight('#fff2dc', 3.0); sun.position.set(-30, 40, 20); scene.add(sun);
  // Where the copies stand: a jittered grid, 6 m apart, each with its own turn and size (a whole-number hash, as core uses).
  const side = Math.ceil(Math.sqrt(N)), gap = 6, places = new Float32Array(N * 4);
  const lot = (i: number, k: number) => { let h = (Math.imul(i | 0, 0x8da6b343) ^ Math.imul(k | 0, 0xd8163841)) | 0; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return ((h >>> 0) % 100000) / 100000; };
  for (let i = 0; i < N; i++) { const gx = i % side, gz = (i / side) | 0; places[i * 4] = (gx - side / 2 + lot(i, 1)) * gap; places[i * 4 + 1] = (gz - side / 2 + lot(i, 2)) * gap; places[i * 4 + 2] = lot(i, 3) * 6.2832; places[i * 4 + 3] = 0.6 + 0.8 * lot(i, 4); }
  const colourOf = (l: any) => { const t = new THREE.DataTexture(l.maps.colour, l.maps.size, l.maps.size, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  const geometryOf = (l: any) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(l.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(l.normals, 3)); g.setAttribute('uv', new THREE.BufferAttribute(l.uvs, 2)); g.setIndex(new THREE.BufferAttribute(l.indices, 1)); return g; };
  const tris = piece.levels.map((l: any) => l.indices.length / 3);
  // (a level takes over where the copy covers about half as much of the screen as the one before, as in rock.ts)
  const reach = [1, 2.2, 4.84].map((k) => 6 * k);
  const frustum = new THREE.Frustum(), view = new THREE.Matrix4();
  let update: () => void, counts: () => Promise<number[]>;

  if (way === 'cpu') {
    const meshes = piece.levels.map((l: any) => { const m = new THREE.InstancedMesh(geometryOf(l), new THREE.MeshStandardNodeMaterial({ map: colourOf(l), roughness: 0.9 }), N); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; });
    const ball = new THREE.Sphere(), at = new THREE.Vector3(), one = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3(), n = new Array(L).fill(0);
    update = () => {
      n.fill(0);
      for (let i = 0; i < N; i++) {
        const s = places[i * 4 + 3]; at.set(places[i * 4], 0.5 * span * s * 0.5, places[i * 4 + 1]);
        ball.center.copy(at); ball.radius = 0.5 * span * s;
        if (!frustum.intersectsSphere(ball)) continue;
        const t = at.distanceTo(camera.position) / (span * s), level = t < reach[0] ? 0 : t < reach[1] ? 1 : t < reach[2] ? 2 : 3;
        at.y = 0; one.compose(at, turn.setFromAxisAngle(up, places[i * 4 + 2]), size.setScalar(s));
        one.toArray(meshes[level].instanceMatrix.array, n[level]++ * 16);
      }
      meshes.forEach((m: any, l: number) => { m.count = n[l]; m.instanceMatrix.needsUpdate = true; });
    };
    counts = async () => [...n];
  } else {
    const placed = instancedArray(places, 'vec4');
    const lists = piece.levels.map(() => instancedArray(N, 'uint'));
    // (each level's draw arguments: how many indices, how many copies, and three zeros. The compute pass counts the copies in.)
    const args = new THREE.IndirectStorageBufferAttribute(new Uint32Array(L * 5) as any, 5);
    piece.levels.forEach((l: any, i: number) => { (args.array as Uint32Array)[i * 5] = l.indices.length; });
    const drawn: any = storage(args, 'uint', L * 5).toAtomic();
    const planes = Array.from({ length: 6 }, () => new THREE.Vector4()), planesNode: any = uniformArray(planes), eye = uniform(new THREE.Vector3());
    const reset = Fn(() => { atomicStore(drawn.element(instanceIndex.mul(5).add(1)), uint(0)); })().compute(L);
    const cull = Fn(() => {
      const p: any = placed.element(instanceIndex), radius = p.w.mul(0.5 * span), centre = vec3(p.x, radius.mul(0.5), p.y);
      const seen = uint(1).toVar();
      for (let i = 0; i < 6; i++) If(dot(planesNode.element(i).xyz, centre).add(planesNode.element(i).w).lessThan(radius.negate()), () => { seen.assign(0); });
      If(seen.equal(1), () => {
        const t = length(centre.sub(eye)).div(p.w.mul(span));
        const put = (l: number) => { const slot = atomicAdd(drawn.element(l * 5 + 1), uint(1)); (lists[l] as any).element(slot).assign(instanceIndex); };
        If(t.lessThan(reach[0]), () => put(0)).ElseIf(t.lessThan(reach[1]), () => put(1)).ElseIf(t.lessThan(reach[2]), () => put(2)).Else(() => put(3));
      });
    })().compute(N);
    piece.levels.forEach((l: any, i: number) => {
      const material = new THREE.MeshStandardNodeMaterial({ map: colourOf(l), roughness: 0.9 });
      const p: any = placed.element((lists[i] as any).element(instanceIndex)), c = cos(p.z), s = sin(p.z);
      const turned = (v: any) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      material.positionNode = turned(positionGeometry).mul(p.w).add(vec3(p.x, 0, p.y));
      material.normalNode = transformNormalToView(turned(normalGeometry));
      const g = geometryOf(l); g.setIndirect(args, i * 20);
      const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; scene.add(mesh);
    });
    update = () => {
      frustum.planes.forEach((pl, i) => planes[i].set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant));
      eye.value.copy(camera.position);
      renderer.compute(reset); renderer.compute(cull);
    };
    counts = async () => { const a = new Uint32Array(await renderer.getArrayBufferAsync(args)); return piece.levels.map((_: any, i: number) => a[i * 5 + 1]); };
  }
  const look = (k: number) => {
    camera.position.set(0, 1.7, 0); camera.lookAt(Math.cos(0.4 + k * 0.005) * 50, 0, Math.sin(0.4 + k * 0.005) * 50); camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  };
  const done = () => (renderer.backend as any).device.queue.onSubmittedWorkDone();
  look(0); update(); renderer.render(scene, camera); await done(); await new Promise((r) => setTimeout(r, 400)); update(); renderer.render(scene, camera); await done();
  w.trial = {
    tris, span,
    counts: async () => { look(0); update(); renderer.render(scene, camera); await done(); return counts(); },
    // (over sixty frames, the eye turning a little each: the page's own time in a frame, and the time until the card has finished it)
    frames: async () => { let page = 0; const t = performance.now(); for (let k = 0; k < 60; k++) { const t0 = performance.now(); look(k); update(); renderer.render(scene, camera); page += performance.now() - t0; await done(); } return { page: page / 60, whole: (performance.now() - t) / 60, calls: (renderer.info.render as any).drawCalls, triangles: renderer.info.render.triangles }; },
    shot: () => { look(0); update(); renderer.render(scene, camera); return canvas.toDataURL('image/png'); },
  };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
