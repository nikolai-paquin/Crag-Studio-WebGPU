// The canyon bench: Terrain's first canyon, built and drawn by Terrain's own code (read from its folder, never
// written to), with Crag's pieces stood on it by stand(), seen from walking height (Terrain's walk view: the eye
// 1.7 m up, a 60-degree field of view). It exists so the owner can judge rock where it will be used.
//
// Address: ?x=&z= where to stand (metres east and south of the land's middle; default, in front of a cliff piece
// near the middle), &turn= which way to face (degrees round from north, clockwise), &tilt= degrees up, &light=
// noon|golden|overcast|dusk, &pieces=none to leave Crag's rock out (the land as Terrain alone draws it), &stones to
// keep Terrain's own loose stones, &shade=none to leave the land's shadow off the pieces, &foot=none to leave the land's ground off their feet, &radius= how far round the place pieces are stood (default 180 m), &talus= how much fallen rock lies below the cliff pieces (0 to 1, default 0.6), &cliff= and &boulder= which recipes, &shot to hold
// still and set window.__ready when drawn. Scripts drive it through window.cragBench.
import { build as buildLand, cliffShare, colourMap, normalMap, normalise as normaliseLand, packsWorn, rocksIn } from '@terrain/core';
import { createStage, createTerrain, loadGroundPacks } from '@terrain/three';
import firstCanyon from '@terrain/first-canyon';
import { kitOf, normalise, stand, validate, type Land, type Recipe, type Rock, type Standing, type StandPiece } from '@crag/core';
import * as THREE from 'three';
import { createFoot, standRock } from '@crag/three';

const params = new URLSearchParams(location.search), shot = params.has('shot');
const note = document.getElementById('note')!;
const say = (html: string) => { note.innerHTML = html; };

// Crag's rock: one boulder, and a cliff recipe (every piece of its kit, if it gives one).
const files = import.meta.glob('../../../rocks/**/recipe.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const recipes = Object.values(files).filter((r) => !validate(r).length).map((r) => normalise(r));
const chosen = [params.get('boulder') ?? 'sandstone-boulder', params.get('cliff') ?? 'canyon-kit'].map((id) => recipes.find((r) => r.id === id)).filter((r): r is Recipe => !!r);

const parts = chosen.flatMap((source) => kitOf(source).map((part) => ({ source, part })));
const buildRock = ({ source, part }: (typeof parts)[number]) => new Promise<Rock>((resolve, reject) => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ rock?: Rock; error?: string }>) => { worker.terminate(); if (e.data.rock) resolve(e.data.rock); else reject(new Error(e.data.error)); };
  worker.postMessage({ recipe: source, piece: part.name });
});

async function main() {
  // Parked on 2026-12-01. Crag's pieces are now node materials, which only three's WebGPU renderer draws, and
  // Terrain's stage still draws with WebGL: its pieces would not appear. The page comes back when Terrain's own
  // stage is on WebGPU (docs/TERRAIN-ASK-WEBGPU.md). &anyway runs it as it is, to see what does and does not draw.
  if (!params.has('anyway')) { say('Parked: Crag now draws with WebGPU and Terrain\u2019s canyon still draws with WebGL, so the pieces cannot be stood on it yet. See docs/TERRAIN-ASK-WEBGPU.md.'); return; }
  const stage = createStage(document.getElementById('stage')!, { lighting: params.get('light') ?? 'noon', view: 'walk', still: shot });
  if (!stage) { say('This browser cannot draw WebGL.'); return; }
  const rocksBuilding = params.get('pieces') === 'none' ? Promise.resolve([] as Rock[]) : Promise.all(parts.map(buildRock));
  await new Promise((r) => setTimeout(r, 30));
  const recipe = normaliseLand(firstCanyon), data = buildLand(recipe, { size: 1025 });
  const landColour = colourMap(data, recipe);
  const terrain = createTerrain(data, recipe, { colour: landColour, normal: normalMap(data) }, { triangles: 500000, anisotropy: Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()) });
  stage.setSubject({ object: terrain, extent: terrain.extent, low: terrain.low, high: terrain.high, groundAt: (x: number, z: number) => terrain.floorAt(x, z), stand: (x: number, z: number) => terrain.standAt(x, z), prepare: (camera: unknown) => terrain.prepare(camera as never), advance: (dt: number) => terrain.advance(dt), sun: (a: number, e: number, s: number) => terrain.setSun(a, e, s) });
  if (params.get('ground') !== 'none') loadGroundPacks(`${import.meta.env.BASE_URL}ground`, packsWorn(data), { size: 512, anisotropy: Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()) }).then((p) => { if (p) { terrain.setGround(p); stage.render(); } }, () => {});

  // Where rock is, as Terrain's pack would say it: the height grid, the cliff share, the loose rocks round the place.
  const cliff = cliffShare(data), cell = data.extent / (data.size - 1), half = data.extent / 2, radius = Number(params.get('radius')) || 180;
  let focus = { x: Number(params.get('fx')), z: Number(params.get('fz')) };
  if (!params.has('fx')) {
    // (the all-cliff sample nearest the land's middle)
    let best = Infinity;
    for (let j = 4; j < data.size - 4; j++) for (let i = 4; i < data.size - 4; i++) if (cliff[j * data.size + i] === 255) { const x = i * cell - half, z = j * cell - half, d = x * x + z * z; if (d < best) { best = d; focus = { x, z }; } }
  }
  // The ground the pieces are stood on is the one Terrain draws: on steep rock its surface is pushed out from the
  // height grid by its broken-rock relief (by metres), and a piece stood by the grid alone would be buried in it.
  const drawn = Float32Array.from(data.height);
  let lifted = 0;
  for (let j = 0; j < data.size; j++) for (let i = 0; i < data.size; i++) {
    const x = i * cell - half, z = j * cell - half;
    if (Math.abs(x - focus.x) > radius + 30 || Math.abs(z - focus.z) > radius + 30) continue;
    const h = terrain.heightAt(x, z);
    lifted = Math.max(lifted, Math.abs(h - data.height[j * data.size + i]));
    drawn[j * data.size + i] = h;
  }
  const land: Land = { size: data.size, extent: data.extent, height: drawn, cliff, rocks: rocksIn(data, recipe, focus.x - radius, focus.z - radius, focus.x + radius, focus.z + radius) };
  say('Building the rock…');
  const rocks = await rocksBuilding;
  // (a piece is known to stand() by its own name; a cliff piece by the size its recipe asks for, since the pieces
  // of a row are spaced by that and overlap by whatever they are built beyond it)
  const pieces: StandPiece[] = rocks.map((r, i) => {
    const b = r.pieces[0].bounds, { source, part } = parts[i];
    return r.kind === 'cliff' ? { id: r.pieces[0].name, kind: 'cliff', width: source.form.width, height: source.form.height, depth: source.form.depth, bury: source.form.bury, front: b.max[2], role: kitOf(source).length > 1 ? (part.role as StandPiece['role']) : 'wall', tier: part.tier, up: part.up, back: part.back }
      : { id: r.pieces[0].name, kind: 'boulder', width: b.max[0] - b.min[0], height: b.max[1], depth: b.max[2] - b.min[2] };
  });
  const stood: Standing[] = stand(land, pieces, { around: { x: focus.x, z: focus.z, radius }, talus: params.has('talus') ? Number(params.get('talus')) : 0.6, vary: 1 });
  // (the ground the bench stands them on is the one Terrain draws, which is finer than the grid between samples)
  // The pieces are lit as the land is. Terrain's sun and its sky (the scene's one directional light and its
  // environment) already reach any standard material; what a piece lacks is the land's own shadow, which Terrain
  // does not cast with a shadow map but works out per fragment from the land's skyline toward the sun (its shade.ts).
  // The same is spliced into each piece's material here, by the fragment's own place on the land, exactly as Terrain
  // does for its loose stones. (`shade` is an object inside the land; using it here changes nothing in Terrain.)
  const landShade = params.get('shade') === 'none' ? undefined : (terrain as unknown as { shade?: { install(material: THREE.Material, lit: string): void } }).shade;
  const toLand = { value: new THREE.Matrix4() }, extent = { value: terrain.extent };
  const dress = (material: THREE.Material & { map: unknown; aoMap: unknown; normalMap: unknown; roughnessMap: unknown; metalnessMap: unknown; metalness: number; roughness: number; color: THREE.Color }) => {
    // (&plain: the pieces in one flat colour, the land's own rock colour, with none of their maps: to tell what the
    // lighting does apart from what the maps do)
    if (params.has('plain')) { material.map = null; material.aoMap = null; material.normalMap = null; material.roughnessMap = null; material.metalnessMap = null; material.metalness = 0; material.roughness = 0.92; material.color.set(String((recipe as { surface?: { rock?: string } }).surface?.rock ?? '#9a6a4c')); }
    if (!landShade) return;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uCragToLand = toLand; shader.uniforms.uCragExtent = extent;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uCragToLand;\nuniform float uCragExtent;\nvarying vec2 vCragAt;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vCragAt = (uCragToLand * modelMatrix * vec4(transformed, 1.0)).xz / uCragExtent + 0.5;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCragAt;');
    };
    material.customProgramCacheKey = () => 'crag-on-land-1';
    landShade.install(material, 'sunShade(vCragAt)');
  };
  // The land's ground is faded onto each piece where the two meet (unless &foot=none): the ground line from the
  // surface Terrain draws, the colour from Terrain's own colour picture of the land at that place.
  const foot = params.get('foot') === 'none' ? undefined : createFoot({ height: drawn, size: data.size, extent: data.extent, colour: landColour });
  for (const r of rocks) terrain.add(standRock(r, stood.filter((s) => s.piece === r.pieces[0].name).map((s) => (s.kind === 'boulder' ? { ...s, y: terrain.heightAt(s.x, s.z) } : s)), dress, foot));
  stage.onFrame(() => { terrain.updateWorldMatrix(true, false); toLand.value.copy(terrain.matrixWorld).invert(); });
  if (rocks.length && !params.has('stones')) {
    // Terrain's own loose stones are left out where Crag stands boulders, so the two are not drawn one in the other.
    // (Its stones are an object of its own inside the land; hiding it here changes nothing in Terrain.)
    const own = (terrain as unknown as { rocks?: { mesh?: { visible: boolean }; near?: { visible: boolean }[] } }).rocks;
    stage.onFrame(() => { if (own?.mesh) own.mesh.visible = false; for (const n of own?.near ?? []) n.visible = false; });
  }

  // Places worth standing: in front of some cliff pieces, and beside the largest boulders.
  const walls = stood.filter((s) => s.kind === 'cliff'), boulders = stood.filter((s) => s.kind === 'boulder').sort((a, b) => b.scale[0] - a.scale[0]);
  const facing = (fromX: number, fromZ: number, toX: number, toZ: number) => (Math.atan2(toX - fromX, -(toZ - fromZ)) * 180) / Math.PI;
  // (walking height on a slope this steep mostly shows the ground a pace away, so the cliff views are taken from a
  // few metres up as well as back: `lift` says how many; the boulder views are from the ground)
  const spots: { name: string; x: number; z: number; turn: number; tilt: number; lift?: number }[] = [];
  walls.slice().sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z)).filter((_, i) => i % 40 === 0).slice(0, 3).forEach((w, i) => {
    const dx = Math.sin(w.turn), dz = Math.cos(w.turn);
    for (const [name, back, side, lift, tilt] of [['face', 34, 0, 8, -6], ['along', 22, 20, 5, -3], ['near', 13, 4, 2, 4]] as const) {
      const x = w.x + dx * back - dz * side, z = w.z + dz * back + dx * side;
      spots.push({ name: `cliff-${i + 1}-${name}`, x, z, turn: facing(x, z, w.x, w.z), tilt, lift });
    }
  });
  boulders.slice(0, 2).forEach((b, i) => { const x = b.x + 3.2 * b.scale[0], z = b.z + 2.4 * b.scale[0]; spots.push({ name: `boulder-${i + 1}`, x, z, turn: facing(x, z, b.x, b.z), tilt: -8 }); });

  const look = (v: { x?: number; z?: number; turn?: number; tilt?: number; lift?: number }) => new Promise<void>((resolve) => {
    stage.setIdleTurn(false);
    stage.look({ x: v.x, z: v.z, turn: v.turn === undefined ? undefined : (v.turn * Math.PI) / 180, tilt: v.tilt === undefined ? undefined : (v.tilt * Math.PI) / 180, lift: v.lift });
    requestAnimationFrame(() => { stage.render(); requestAnimationFrame(() => { stage.render(); resolve(); }); });
  });
  const first = spots[0] ?? { x: focus.x + 20, z: focus.z + 20, turn: 0, tilt: 0 };
  await look({ x: params.has('x') ? Number(params.get('x')) : first.x, z: params.has('z') ? Number(params.get('z')) : first.z, turn: params.has('turn') ? Number(params.get('turn')) : first.turn, tilt: params.has('tilt') ? Number(params.get('tilt')) : first.tilt });
  say(rocks.length ? `<b>${walls.length}</b> cliff pieces and <b>${boulders.length}</b> boulders stood within ${radius} m · drag to look, WASD to walk` : 'The land as Terrain alone draws it');

  (window as unknown as { cragBench: unknown }).cragBench = {
    /** Places worth standing, each with where to stand and which way to face (degrees). */
    spots: () => spots,
    /** What was stood: each piece's id, place, turn and scale. */
    stood: () => stood,
    /** Stands the eye at a place facing a way (degrees round from north, and up), `lift` metres above walking height if given; resolves when drawn. */
    look,
    eye: () => stage.eye(),
    setLight: (l: string) => { stage.setLighting(l); stage.render(); },
    stats: () => ({ cliffs: walls.length, boulders: boulders.length, lifted, shaded: !!landShade, exposure: stage.renderer.toneMappingExposure, lights: stage.scene.children.filter((o) => (o as { isLight?: boolean }).isLight).map((o) => `${o.type} ${(o as unknown as { intensity: number }).intensity.toFixed(2)}`), environment: !!stage.scene.environment, drawn: stage.stats() }),
    screenshot: () => { stage.render(); return stage.renderer.domElement.toDataURL('image/png'); },
  };
  (window as unknown as { __ready: boolean }).__ready = true;
}
main().catch((e) => { say(`The bench failed: ${String(e)}`); (window as unknown as { __failed: string }).__failed = String(e); });
