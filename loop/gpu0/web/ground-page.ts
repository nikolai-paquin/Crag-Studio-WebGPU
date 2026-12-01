// M0 trial P2 (throwaway): a flat stretch of one baked stone ground seen from eye height, drawn with the present
// GLSL material on WebGL (?mode=gl) or the trial node material on WebGPU (?mode=gpu), same eye, same light.
import * as GL from 'three';
import * as GPU from 'three/webgpu';
import { buildGround, dress, normalise, type Recipe } from '@crag/core';
import { createGroundMaterial } from '@crag/three';
import { createGroundMaterialGPU } from './ground-gpu';
const q = new URLSearchParams(location.search), mode = q.get('mode') ?? 'gpu', w = window as any;
const recipes = Object.values(import.meta.glob('../../../rocks/*/*/recipe.json', { eager: true, import: 'default' })) as Recipe[];
const grounds = import.meta.glob('../../../grounds/*/ground.json', { eager: true, import: 'default' }) as Record<string, any>;
try {
  const file = Object.values(grounds).find((g) => g.id === (q.get('id') ?? 'gravel-lot'));
  const recipe = (id: string) => structuredClone(recipes.find((r) => r.id === id)!);
  const a = recipe(file.stones), from = file.rock ? dress(a, recipe(file.rock)) : a;
  if (file.rock) from.weather = { ...from.weather, round: normalise(a).weather.round };
  const ground = buildGround(from, { size: 1024, ...file.bake, ...(q.get('size') ? { size: Number(q.get('size')) } : {}) });
  const T: any = mode === 'gl' ? GL : GPU, canvas = document.createElement('canvas');
  document.body.append(canvas);
  const renderer: any = mode === 'gl' ? new GL.WebGLRenderer({ canvas, antialias: true }) : new GPU.WebGPURenderer({ canvas, antialias: true });
  if (mode !== 'gl') { await renderer.init(); if (!renderer.backend.isWebGPUBackend) throw new Error('not WebGPU'); }
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false); renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1500);
  scene.background = new T.Color(file.sky ?? '#b4c6d6');
  scene.add(new T.HemisphereLight('#dbe8f5', '#6b5d4c', 1.0));
  const sun = new T.DirectionalLight('#fff2dc', 3.0); sun.position.set(-30, 40, 20); scene.add(sun);
  const made = mode === 'gl' ? createGroundMaterial(ground, file.material) : createGroundMaterialGPU(ground, file.material);
  const N = 100, W = 200, pos = new Float32Array((N + 1) * (N + 1) * 3), uvs = new Float32Array((N + 1) * (N + 1) * 2), index: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = (i / N - 0.5) * W, z = (j / N - 0.5) * W, k = j * (N + 1) + i; pos[k * 3] = x; pos[k * 3 + 2] = z; uvs[k * 2] = x / ground.span; uvs[k * 2 + 1] = z / ground.span; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * (N + 1) + i; index.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uvs, 2)); g.setIndex(index); g.computeVertexNormals();
  scene.add(new T.Mesh(g, made.material));
  const eye = (q.get('eye') ?? '0.3,1.6,0.2').split(',').map(Number), at = (q.get('at') ?? '6,0,4').split(',').map(Number);
  camera.position.set(eye[0], eye[1], eye[2]); camera.lookAt(at[0], at[1], at[2]);
  const done = async () => { if (mode === 'gl') { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } else await renderer.backend.device.queue.onSubmittedWorkDone(); };
  renderer.render(scene, camera); await done(); await new Promise((r) => setTimeout(r, 300)); renderer.render(scene, camera); await done();
  w.trial = {
    // (the time to draw a frame and have the graphics card finish it, over forty frames, the eye moving a little each)
    frame: async () => { const t = performance.now(); for (let i = 0; i < 40; i++) { camera.position.x = eye[0] + i * 0.01; renderer.render(scene, camera); await done(); } camera.position.x = eye[0]; return (performance.now() - t) / 40; },
    shot: () => { renderer.render(scene, camera); return canvas.toDataURL('image/png'); },
  };
  w.__ready = true;
} catch (e) { w.__failed = String((e as any)?.stack ?? e); }
