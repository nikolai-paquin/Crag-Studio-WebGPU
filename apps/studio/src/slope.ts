// The test slope: a made-up piece of land (a steep face 14 m high that bends along its length, flat above and
// below, plain ground) with a cliff recipe's kit stood along it by stand(), and fallen stones below. It is for
// judging how the pieces of a kit work together (rows, joins, bends, steps, talus) with nothing else in the way; the
// canyon bench is where they are judged on Terrain's land.
//
// Address (slope.html): ?cliff= and &boulder= which recipes (default canyon-kit and sandstone-boulder), &talus= 0 to 1, &vary= 0 to 1 (how much pieces differ as stood; default 1),
// &outcrop= outcrop recipes to stand on a few made-up rocks on the face (and &cliff=none to see them on the bare slope), &steep= the face's angle in degrees (default 58), &foot=none to leave the ground off the rock's foot, &preview for quick builds without maps, &turn= &tilt= &zoom= the
// view, &light=, &shot to hold still and set window.__ready when drawn. Scripts drive it through window.cragSlope.
import { kitOf, normalise, stand, validate, type Land, type Recipe, type Rock, type StandPiece } from '@crag/core';
import { createFoot, createStage, standRock, LIGHTINGS, type Lighting } from '@crag/three';
import * as THREE from 'three/webgpu';
import type { BuildReply, BuildRequest } from './worker';

const params = new URLSearchParams(location.search), shot = params.has('shot');
const note = document.getElementById('note')!;
const files = import.meta.glob('../../../rocks/**/recipe.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const recipes = Object.values(files).filter((r) => !validate(r).length).map((r) => normalise(r));
const chosen = [params.get('boulder') ?? 'sandstone-boulder', params.get('cliff') ?? 'canyon-kit', ...(params.get('outcrop') ?? '').split(',').filter(Boolean)].map((id) => recipes.find((r) => r.id === id)).filter((r): r is Recipe => !!r);
const parts = chosen.flatMap((source) => kitOf(source).map((part) => ({ source, part })));
const buildPiece = ({ source, part }: (typeof parts)[number]) => new Promise<Rock>((resolve, reject) => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<BuildReply>) => { worker.terminate(); if (e.data.rock) resolve(e.data.rock); else reject(new Error(e.data.error)); };
  worker.postMessage({ id: 0, recipe: source, quality: params.has('preview') ? 'preview' : 'full', piece: part.name } satisfies BuildRequest);
});

const GROUND = '#8a6046';
// The land: 160 m a side at a metre a sample. The face's top edge wanders east and west along its length.
// (scripts/cover.mjs makes the same land to measure how well a kit covers it: keep the two the same)
const size = 161, extent = 160, half = extent / 2, tall = 14, steep = Number(params.get('steep')) || 58, run = tall / Math.tan((steep * Math.PI) / 180);
const land: Land = { size, extent, height: new Float32Array(size * size), cliff: new Uint8Array(size * size), rocks: new Float32Array(0) };
for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
  const x = i - half, z = j - half, edge = 11 * Math.sin(z / 21) + 5 * Math.sin(z / 9 + 1), t = (x - edge) / run;
  land.height[j * size + i] = t <= 0 ? tall : t >= 1 ? 0 : tall * (1 - t);
  if (t > 0.08 && t < 0.92 && Math.abs(z) < half - 12) land.cliff[j * size + i] = 255;
}

// With &outcrop=, a few made-up rocks lie on the face as Terrain's rock list would give them (x, z, ground height,
// width, turn, height over width, and 5 for "on a face"): masses 4 to 10 m across, part way up, along its length.
if (params.get('outcrop')) {
  const spots = [[-52, 0.45, 7], [-30, 0.6, 5], [-8, 0.4, 9], [14, 0.55, 6], [36, 0.35, 8], [56, 0.6, 4.5]];
  land.rocks = new Float32Array(spots.flatMap(([z, t, across]) => { const x = 11 * Math.sin(z / 21) + 5 * Math.sin(z / 9 + 1) + t * run; return [x, z, tall * (1 - t), across, 0, 0.8, 5]; }));
}

async function main() {
  const light = (LIGHTINGS as readonly string[]).includes(params.get('light') ?? '') ? (params.get('light') as Lighting) : 'studio';
  const stage = await createStage(document.getElementById('stage')!, { lighting: light, still: shot, zoom: Number(params.get('zoom')) || 2.6 });
  if (!stage) { note.textContent = 'This browser has no WebGPU, which this page draws with.'; return; }
  stage.setGroundCut(false);
  const rocks = await Promise.all(parts.map(buildPiece));
  const pieces: StandPiece[] = rocks.map((r, i) => {
    const b = r.pieces[0].bounds, { source, part } = parts[i];
    if (r.kind === 'outcrop') return { id: r.pieces[0].name, kind: 'outcrop', width: source.form.width, height: source.form.height, depth: source.form.depth, bury: source.form.bury };
    return r.kind === 'cliff' ? { id: r.pieces[0].name, kind: 'cliff', width: source.form.width, height: source.form.height, depth: source.form.depth, bury: source.form.bury, front: b.max[2], role: kitOf(source).length > 1 ? (part.role as StandPiece['role']) : 'wall', tier: part.tier, up: part.up, back: part.back }
      : { id: r.pieces[0].name, kind: 'boulder', width: b.max[0] - b.min[0], height: b.max[1], depth: b.max[2] - b.min[2] };
  });
  const stood = stand(land, pieces, { talus: params.has('talus') ? Number(params.get('talus')) : 0.6, vary: params.has('vary') ? Number(params.get('vary')) : 1 });

  const scene = new THREE.Group();
  scene.name = 'test slope';
  const positions = new Float32Array(size * size * 3), indices: number[] = [];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) positions.set([i - half, land.height[j * size + i], j - half], (j * size + i) * 3);
  for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) { const a = j * size + i; indices.push(a, a + size, a + 1, a + 1, a + size, a + size + 1); }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  ground.setIndex(indices);
  ground.computeVertexNormals();
  const earth = new THREE.Mesh(ground, new THREE.MeshStandardNodeMaterial({ color: GROUND, roughness: 1, metalness: 0 }));
  earth.receiveShadow = true;
  scene.add(earth);
  // (the ground faded onto the rock where the two meet, unless &foot=none)
  const foot = params.get('foot') === 'none' ? undefined : createFoot({ height: land.height, size, extent, colour: GROUND });
  for (const r of rocks) scene.add(standRock(r, stood.filter((s) => s.piece === r.pieces[0].name), undefined, foot));
  stage.setSpecimen(scene);
  stage.setView({ turn: ((Number(params.get('turn')) || 62) * Math.PI) / 180, tilt: ((Number(params.get('tilt')) || 14) * Math.PI) / 180 });
  stage.setIdleTurn(false);
  const walls = stood.filter((s) => s.kind === 'cliff');
  note.innerHTML = `<b>${walls.length}</b> cliff pieces in <b>${new Set(walls.map((w) => w.row)).size}</b> rows <b>${stood.filter((s) => s.kind === 'outcrop').length}</b> outcrops and <b>${stood.filter((s) => s.kind === 'boulder').length}</b> fallen stones on a made-up slope · drag to turn`;
  (window as unknown as Record<string, unknown>).cragSlope = {
    stood: () => stood,
    /** Turn and tilt in degrees, zoom in times the fitted view; resolves after a frame is drawn. */
    look: (v: { turn?: number; tilt?: number; zoom?: number }) => new Promise<void>((resolve) => {
      stage.setView({ turn: v.turn === undefined ? undefined : (v.turn * Math.PI) / 180, tilt: v.tilt === undefined ? undefined : (v.tilt * Math.PI) / 180, zoom: v.zoom });
      requestAnimationFrame(() => { stage.render(); resolve(); });
    }),
    screenshot: () => { stage.render(); return stage.canvas.toDataURL('image/png'); },
  };
  requestAnimationFrame(() => requestAnimationFrame(() => { stage.render(); (window as unknown as { __ready: boolean }).__ready = true; }));
}
main().catch((e) => { note.textContent = String(e); (window as unknown as { __failed: string }).__failed = String(e); });
