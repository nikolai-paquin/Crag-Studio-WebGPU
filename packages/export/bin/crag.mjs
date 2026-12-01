#!/usr/bin/env node
// The crag command: builds a recipe and writes its GLB.
//   crag export <recipe.json> [-o out/] [--levels 0,1,2,3] [--png] [--separate] [--detail 0.5] [--fit] [--threads n]
//   crag ground <recipe.json | grounds/<id>/ground.json> [-o out/] [--rocks dir] [--size 1024] [--span m] [--least m] [--most m] [--cover 0.92] [--pattern rake|tracks|ripples|current] [--shapes stones|shells|branches] [--fines 0.45] [--relief m] [--png]
//   crag check <recipe.json>
// It runs the built packages (npm run build first). The CLI's shape follows Foliage's foliage.mjs (same author, MIT).
import { mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2), command = args.shift();
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const usage = () => { console.log('Usage:\n  crag export <recipe.json> [-o out/] [--levels 0,1,2,3] [--png] [--separate] [--detail 0.5] [--fit] [--threads n]\n  crag ground <recipe.json | grounds/<id>/ground.json> [-o out/] [--rocks dir] [--size 1024] [--span m] [--least m] [--most m] [--cover 0.92] [--pattern rake|tracks|ripples|current] [--shapes stones|shells|branches] [--fines 0.45] [--relief m] [--png]\n  crag check <recipe.json>'); process.exit(command ? 1 : 0); };
if (command !== 'export' && command !== 'check' && command !== 'ground') usage();

let core, exporter;
try { core = await import('@crag/core'); exporter = await import('@crag/export'); } catch { console.error('The packages are not built yet: run "npm run build" first.'); process.exit(1); }

const out = flag('-o') ?? 'out', levels = flag('--levels'), png = has('--png'), separate = has('--separate');
// (--detail: how much of each level's triangle budget to spend, 0.05 to 1; lighter rock for a game that needs it)
const detailText = flag('--detail'), detail = detailText === undefined ? 1 : Number(detailText);
if (!(detail >= 0.05 && detail <= 1)) { console.error('--detail takes a number from 0.05 to 1.'); process.exit(1); }
// (--threads: how many worker threads share a build's bake; the machine's cores less one, at most eight, if not
// given; 1 for none. The files are the same bytes however many: only the wait changes.)
const threadsText = flag('--threads');
const file = args[0];
if (!file) usage();
const input = JSON.parse(readFileSync(resolve(file), 'utf8'));
// A ground file (grounds/<id>/ground.json) names its stones and says how to bake them; it is not a recipe.
const groundFile = command === 'ground' && typeof input.stones === 'string' && input.bake && typeof input.bake === 'object';
if (!groundFile) {
  const problems = core.validate(input);
  if (problems.length) { console.error(`Not a valid recipe:\n- ${problems.join('\n- ')}`); process.exit(1); }
}
if (command === 'ground') {
  // A tiling square of stone ground baked from the recipe's stones (docs/EXPORT.md, "Stone ground"): four pictures
  // and a JSON file saying what they cover.
  const num = (name) => { const v = flag(name); return v === undefined ? undefined : Number(v); };
  const flags = { size: num('--size'), span: num('--span'), least: num('--least'), most: num('--most'), cover: num('--cover'), relief: num('--relief'), pattern: flag('--pattern'), shapes: flag('--shapes'), fines: num('--fines'), pitch: num('--pitch') };
  for (const k of Object.keys(flags)) if (flags[k] === undefined) delete flags[k];
  let stones = input, base = {};
  if (groundFile) {
    // Find a recipe by its id: the repo's rocks/<kind>/<id>/recipe.json, the repo being two folders above the ground file's folder.
    const rocksDir = flag('--rocks') ?? join(dirname(resolve(file)), '..', '..', 'rocks');
    const recipeOf = (id) => {
      if (existsSync(rocksDir)) for (const kind of readdirSync(rocksDir)) {
        const at = join(rocksDir, kind, id, 'recipe.json');
        if (existsSync(at)) return JSON.parse(readFileSync(at, 'utf8'));
      }
      console.error(`No recipe called ${id} under ${rocksDir}/*/*/recipe.json (use --rocks <dir>).`); process.exit(1);
    };
    stones = recipeOf(input.stones);
    // (stones put in another rock take its colours and surface but keep their own sharpness: a broken stone stays broken)
    if (input.rock) { const made = core.dress(stones, recipeOf(input.rock)); made.weather = { ...made.weather, round: core.normalise(stones).weather.round }; stones = made; }
    const problems = core.validate(stones);
    if (problems.length) { console.error(`Not a valid recipe:\n- ${problems.join('\n- ')}`); process.exit(1); }
    base = input.bake;
  }
  // (the file's bake options, then any given on the command line)
  const options = { ...base, ...flags };
  const ground = core.buildGround(stones, options), id = input.id;
  mkdirSync(resolve(out), { recursive: true });
  const write = async (name, data) => { const file = `${id}_ground_${name}.${png ? 'png' : 'jpg'}`, bytes = png ? await exporter.encodePNG(data, ground.size, ground.size, 4) : exporter.encodeJPEG(data, ground.size, ground.size, 4, name === 'normal' ? 92 : 86); writeFileSync(join(resolve(out), file), bytes); return { file, bytes: bytes.length }; };
  const files = { colour: await write('colour', ground.colour), normal: await write('normal', ground.normal), orm: await write('orm', ground.orm), height: await write('height', ground.height) };
  const about = { generator: 'crag', kind: 'ground', id, size: ground.size, span: +ground.span.toFixed(4), heightRange: +ground.heightRange.toFixed(4), pitch: +ground.pitch.toFixed(6), stones: ground.stones, cover: +ground.cover.toFixed(3), options,
    maps: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.file])), reading: 'Tile over any area with texture coordinates of the place in metres over span. colour is sRGB; normal has x right, y down the rows, z up; orm has occlusion in red and roughness in green; height is red, 0 to heightRange metres.' };
  writeFileSync(join(resolve(out), `${id}_ground.json`), JSON.stringify(about, null, 2));
  console.log(`${input.name ?? id} ground: ${ground.stones} stones on ${ground.span.toFixed(2)} m, ${ground.size} px, ${Object.values(files).map((f) => `${f.file} ${(f.bytes / 1024).toFixed(0)} KB`).join(', ')}`);
  process.exit(0);
}
const recipe = core.normalise(input), kit = core.kitOf(recipe);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
if (command === 'export') mkdirSync(resolve(out), { recursive: true });
const listed = [];
// A build's bake shared out among worker threads (core's buildWith(); bake-worker.mjs does each share).
const threads = Math.max(1, Math.min(8, threadsText === undefined ? (await import('node:os')).availableParallelism() - 1 : Math.floor(Number(threadsText)) || 1));
let hands = [];
if (threads > 1) {
  const { Worker } = await import('node:worker_threads');
  hands = Array.from({ length: threads }, () => ({ worker: new Worker(new URL('./bake-worker.mjs', import.meta.url)), busy: false }));
}
const waiting = [];
const deal = () => {
  for (const hand of hands) {
    if (hand.busy || !waiting.length) continue;
    const job = waiting.shift();
    hand.busy = true;
    hand.worker.once('message', (m) => { hand.busy = false; if (m.part) job.done(m.part); else job.fail(new Error(m.error ?? 'A share of the bake failed.')); deal(); });
    hand.worker.postMessage({ id: 0, task: job.task });
  }
};
const built = (recipe, options) => (hands.length ? core.buildWith(recipe, options, (tasks) => { const all = Promise.all(tasks.map((task) => new Promise((done, fail) => waiting.push({ task, done, fail })))); deal(); return all; }, threads * 2) : Promise.resolve(core.build(recipe, options)));
// (a recipe that gives a kit is written piece by piece, each its own GLB, with kit.json saying how they stand together)
for (const part of kit) {
  const rock = await built(recipe, { piece: part.name, detail }), piece = rock.pieces[0], name = piece.name;
  console.log(`${recipe.name}${kit.length > 1 ? `, ${part.name}` : ''} (${rock.size}): ${rock.facts.blocks} blocks, built in ${Math.round(rock.facts.ms)} ms, fingerprint ${core.fingerprint(rock)}`);
  piece.levels.forEach((l, i) => {
    const c = core.closed(l);
    console.log(`  ${name} level ${i}: ${l.triangles} triangles, ${l.charts} charts, map ${l.maps.size}, ${c.ok ? 'closed' : 'NOT CLOSED'}, outline ${core.silhouette(piece.levels[0], l).toFixed(3)}`);
  });
  if (command !== 'export') continue;
  // (--fit: write the pictures at a lower quality if that is what it takes to keep the file inside its size's budget)
  const options = { pictures: png ? 'png' : 'jpeg', ...(levels ? { levels: levels.split(',').map(Number) } : {}), ...(args.includes('--fit') ? { most: exporter.GLB_BUDGET[rock.size] } : {}) };
  const all = await exporter.exportGLB(rock, input, options);
  writeFileSync(join(resolve(out), `${name}.glb`), all.glb);
  console.log(`  wrote ${join(out, `${name}.glb`)} (${kb(all.glb.length)})`);
  listed.push(exporter.kitEntry(part, rock));
  if (separate) for (const { level } of all.levels) {
    const one = await exporter.exportGLB(rock, input, { ...options, levels: [level] });
    writeFileSync(join(resolve(out), `${name}_LOD${level}.glb`), one.glb);
    console.log(`  wrote ${join(out, `${name}_LOD${level}.glb`)} (${kb(one.glb.length)})`);
  }
}
if (command === 'export' && kit.length > 1) {
  // kit.json: what each piece is and how the pieces stand together (docs/EXPORT.md, "A kit").
  const about = exporter.kitFile(recipe, listed);
  writeFileSync(join(resolve(out), 'kit.json'), JSON.stringify(about, null, 2));
  console.log(`  wrote ${join(out, 'kit.json')}`);
}
for (const hand of hands) await hand.worker.terminate();
