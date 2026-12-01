// M1 (for looking): the foot blend and the fade between levels, drawn by the adapter as it was on WebGL (?mode=gl,
// loop/gpu1/webgl-ref) and as ported (?mode=gpu), same eye, same light.
//   ?what=foot  three boulders stood by standRock() on a tilted plane of sand, the sand faded onto them
//   ?what=fade  a row of forty boulders by standMany(), running away from the eye through every hand-over
import * as GL from 'three';
import * as GPU from 'three/webgpu';
import { build } from '@crag/core';
import * as now from '@crag/three';
// @ts-ignore
import * as was from '@crag/three-gl';
declare const __ROOT__: string;
const q = new URLSearchParams(location.search), mode = q.get('mode') ?? 'gpu', what = q.get('what') ?? 'foot', w = window as any;
try {
  const rock = build(await (await fetch(`/@fs${__ROOT__}/rocks/boulder/amphibolite/recipe.json`)).json());
  const T: any = mode === 'gl' ? GL : GPU, A: any = mode === 'gl' ? was : now, canvas = document.createElement('canvas');
  document.body.append(canvas);
  const renderer: any = mode === 'gl' ? new GL.WebGLRenderer({ canvas, antialias: true }) : await now.createRenderer({ canvas });
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false); renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 2000);
  scene.background = new T.Color('#b4c6d6');
  scene.add(new T.HemisphereLight('#dbe8f5', '#6b5d4c', 1.0));
  const sun = new T.DirectionalLight('#fff2dc', 3.0); sun.position.set(-30, 40, 20); scene.add(sun);
  // (&shadow: the sun casts shadows, to see that copies stood either way cast the same ones)
  if (q.has('shadow')) { renderer.shadowMap.enabled = true; sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 200 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05; }
  let before = () => {};
  if (what === 'foot') {
    // (a land 30 m across that rises to the east: its height grid, and a mesh of it)
    const size = 33, extent = 30, height = new Float32Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) height[j * size + i] = 0.25 * ((i / (size - 1) - 0.5) * extent) + 0.3 * Math.sin(j * 0.7);
    const at = (x: number, z: number) => 0.25 * x + 0.3 * Math.sin(((z / extent + 0.5) * (size - 1)) * 0.7);
    const g = new T.PlaneGeometry(extent, extent, size - 1, size - 1).rotateX(-Math.PI / 2), p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) p.setY(k, height[k]);
    g.computeVertexNormals();
    scene.add(new T.Mesh(g, new (mode === 'gl' ? GL.MeshStandardMaterial : GPU.MeshStandardNodeMaterial)({ color: '#b08a5a', roughness: 1 })));
    const foot = A.createFoot({ height, size, extent, colour: '#b08a5a', band: 0.6 });
    const places = [[-2.2, 0.5, 0.4, 1], [0.4, -0.3, 2.1, 1.3], [2.8, 0.6, 4.0, 0.8]].map(([x, z, turn, s]) => ({ x, y: at(x, z) - 0.15, z, turn, scale: [s, s, s] }));
    scene.add(A.standRock(rock, places, undefined, foot));
    camera.position.set(0.5, 3.2, 9); camera.lookAt(0.3, 0.4, 0);
  } else {
    const places: any[] = Array.from({ length: 40 }, (_, i) => ({ x: (i % 2 ? 1.6 : -1.6) + 0.25 * i, y: 0, z: -i * 2.6, turn: i * 1.3, scale: [1, 1, 1] }));
    // (&card: the choosing done on the graphics card, M3; &n= more copies, on a grid, for timing)
    const count = Number(q.get('n') ?? 0), side = Math.ceil(Math.sqrt(count));
    if (count) { places.length = 0; for (let i = 0; i < count; i++) places.push({ x: ((i % side) - side / 2) * 6 + (i * 7919 % 100) / 40, y: 0, z: -(((i / side) | 0)) * 6 - (i * 104729 % 100) / 40, turn: i * 1.3, scale: [1, 1, 1] }); }
    const many = A.standMany(rock, places, q.has('card') ? { compute: renderer } : {});
    scene.add(many.group);
    scene.add(new T.Mesh(new T.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new (mode === 'gl' ? GL.MeshStandardMaterial : GPU.MeshStandardNodeMaterial)({ color: '#8d877a', roughness: 1 })));
    scene.children[scene.children.length - 1].receiveShadow = true;
    camera.position.set(0, 2.2, 7); camera.lookAt(3, 0.6, -30);
    before = () => many.update(camera);
    w.drawn = () => many.drawn();
  }
  const draw = () => { before(); renderer.render(scene, camera); };
  draw(); await new Promise((r) => setTimeout(r, 400)); draw();
  const done = () => (mode === 'gl' ? Promise.resolve() : now.finished(renderer));
  w.trial = { shot: () => { draw(); return canvas.toDataURL('image/png'); },
    frames: async () => { let page = 0; for (let i = 0; i < 25; i++) { draw(); await done(); } const t = performance.now(); for (let i = 0; i < 60; i++) { camera.position.x = i * 0.02; const t0 = performance.now(); draw(); page += performance.now() - t0; await done(); } camera.position.x = 0; return { page: page / 60, whole: (performance.now() - t) / 60 }; } };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
