#!/usr/bin/env node
// The gate: every check a change must pass. Prints one line per check and ends with GATE PASSED or GATE FAILED (n).
// Adapted from Foliage's gate, itself from Texture.io's (same author, MIT); the checks are rewritten for rock.
//
//   node scripts/gate.mjs            every check
//   --no-shots                       skip the browser checks (screenshots, the studio, the browser's own build)
//   --only a,b                       per-recipe checks for these ids only (the last line then says "partial")
//   --update                         accept the present screenshots and fingerprints as the baselines
//   --no-units                       skip the unit tests (the last line then says so): for the short run on GitHub,
//                                    whose machines take hours over them; never for accepting a change
//
// The budgets below are the owner's (PLAN.md section 5, CLAUDE.md). They are not to be changed here without the
// owner's say.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const only = value('--only')?.split(',').filter(Boolean) ?? null;
const update = flag('--update'), shots = !flag('--no-shots'), units = !flag('--no-units');

const MB = 1024 * 1024;
const BUDGET = {
  recipeBytes: 2048,
  bundleGzipKB: 120, // core + three adapter, without three.js
  previewMs: 300,
  lowestBytes: 60 * 1024,
  shotDiffShare: 0.015,
  outline: [1, 0.97, 0.94, 0.88], // the least a level may keep of level 0's outline
  boundsShare: 0.02,
  coverPercent: 1, // the most of a face that may show as bare ground, above the foot, through a kit stood on the test slope (set by the owner on 2026-11-28)
  size: {
    stone: { triangles: [2400, 400, 120, 40], map: 512, glb: 0.4 * MB, buildMs: 6000 },
    boulder: { triangles: [8000, 1200, 350, 80], map: 1024, glb: 1.3 * MB, buildMs: 6000 },
    block: { triangles: [16000, 2500, 700, 150], map: 4096, glb: 10.5 * MB, buildMs: 80000 },
    cliff: { triangles: [24000, 4000, 1200, 250], map: 4096, glb: 10.5 * MB, buildMs: 80000 },
  },
  // (reported, with a low floor against a surface that is all lumps. It was 0.5 while pieces were whole blocks; the
  // owner judged those brick-like on 2026-11-26, and faces are now broken across beds and joints, so less lies along them)
  flatShare: 0.2,
};
const PORT = 5212;

let failed = 0, checks = 0;
const ok = (name, detail = '') => { checks++; console.log(`ok    ${name}${detail ? `  (${detail})` : ''}`); };
const fail = (name, detail = '') => { checks++; failed++; console.log(`FAIL  ${name}${detail ? `  (${detail})` : ''}`); };
const check = (pass, name, detail = '') => (pass ? ok(name, detail) : fail(name, detail));
const run = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { cwd: root, encoding: 'utf8', shell: false, ...opts });
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

// 1. Types and unit tests.
{
  const types = run('npm', ['run', 'typecheck', '--silent']);
  check(types.status === 0, 'types', types.status === 0 ? '' : (types.stdout + types.stderr).trim().split('\n').slice(0, 6).join(' | '));
  if (units) {
    const unit = run('npx', ['vitest', 'run', '--reporter=dot']);
    const line = (unit.stdout + unit.stderr).split('\n').find((l) => /Tests\s/.test(l))?.trim() ?? '';
    check(unit.status === 0, 'unit tests', line.replace(/\s+/g, ' '));
  } else console.log('skip  unit tests  (--no-units)');
}

// 2. The build, and the size of what a page would load (without three.js).
{
  const built = run('npm', ['run', 'build', '--silent']);
  check(built.status === 0, 'build', built.status === 0 ? '' : (built.stdout + built.stderr).trim().split('\n').slice(-4).join(' | '));
  if (built.status !== 0) { console.log(`GATE FAILED (${failed})`); process.exit(1); }
  const gz = ['packages/core/dist/index.js', 'packages/three/dist/index.js'].map((f) => gzipSync(readFileSync(join(root, f))).length);
  check((gz[0] + gz[1]) / 1024 <= BUDGET.bundleGzipKB, 'bundle size', `core ${kb(gz[0])} + adapter ${kb(gz[1])} gzipped of ${BUDGET.bundleGzipKB} KB`);
  const three = readFileSync(join(root, 'packages/three/dist/index.js'), 'utf8'), core = readFileSync(join(root, 'packages/core/dist/index.js'), 'utf8');
  // (the adapter draws with WebGPU alone: it takes three from its WebGPU build and its shading language, bundles
  // none of it, and patches no WebGL shader)
  const from = [...three.matchAll(/from\s*["']([^"']+)["']/g)].map((m) => m[1]).filter((n) => n.startsWith('three'));
  check(from.includes('three/webgpu') && !/Renderer\s*=\s*class|class WebGPURenderer|class WebGLRenderer/.test(three), 'three.js is not bundled into the adapter');
  check(from.every((n) => n === 'three/webgpu' || n === 'three/tsl' || n.startsWith('three/examples/jsm/')), 'the adapter takes three.js from its WebGPU build only', [...new Set(from)].join(' '));
  check(!/onBeforeCompile|ShaderMaterial|WebGLRenderer|forceWebGL/.test(three), 'the adapter has no WebGL shader code and asks for no WebGL');
  check(!/from\s*["']three/.test(core) && !/\bdocument\.|\bwindow\./.test(core), 'core has no three.js and no DOM');
  check(!/Math\.random\(|Date\.now\(/.test(core), 'core takes no randomness or time from the machine');
}

// 3. Rules that can be read from the files.
{
  const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { if (f === 'node_modules' || f === 'dist' || f.startsWith('.')) continue; const p = join(dir, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); } return out; };
  const pictures = [...(existsSync(join(root, 'rocks')) ? walk(join(root, 'rocks')) : []), ...(existsSync(join(root, 'assets')) ? walk(join(root, 'assets')) : [])].filter((f) => /\.(png|jpe?g|webp|ktx2|glb|gltf|obj|fbx|exr|hdr)$/i.test(f)).map((f) => relative(root, f));
  const provenance = JSON.parse(readFileSync(join(root, 'PROVENANCE.json'), 'utf8'));
  const missing = pictures.filter((f) => !provenance.some((p) => p.path === f && /^(CC0|original work)/i.test(p.licence ?? '')));
  check(!missing.length, 'every picture and model under rocks/ and assets/ has provenance (CC0 or original work)', missing.length ? missing.slice(0, 4).join(', ') : `${pictures.length} files`);
  const source = [...walk(join(root, 'packages')), ...walk(join(root, 'apps'))].filter((f) => /\.(ts|mjs|css|html)$/.test(f) && !f.includes(`${join('test', '')}`));
  const refs = source.filter((f) => /['"`/]reference\//.test(readFileSync(f, 'utf8')));
  check(!refs.length, 'nothing in packages/ or apps/ reads the reference photographs', refs.map((f) => relative(root, f)).join(', '));
  // (the canyon bench is the one place that reads Terrain, for judging only: it is never built or depended on)
  const neighbours = source.filter((f) => !f.includes(`${join('apps', 'bench')}`)).filter((f) => /Foliage Generator|Terrian builder|Texture Studio/.test(readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  check(!neighbours.length, 'no package or app but the canyon bench reads a neighbouring repo', neighbours.map((f) => relative(root, f)).join(', '));
}

// 4. Every recipe: where it is, what it holds, and the rock it builds.
const core = await import('@crag/core'), exporter = await import('@crag/export');
const recipes = [];
{
  const kinds = existsSync(join(root, 'rocks')) ? readdirSync(join(root, 'rocks')).filter((k) => statSync(join(root, 'rocks', k)).isDirectory()) : [];
  for (const kind of kinds) for (const id of readdirSync(join(root, 'rocks', kind))) {
    const file = join(root, 'rocks', kind, id, 'recipe.json');
    if (existsSync(file)) recipes.push({ kind, id, file });
  }
  check(recipes.length > 0, 'recipes found', `${recipes.length}`);
  const ids = recipes.map((r) => r.id);
  check(new Set(ids).size === ids.length, 'no id is used twice');
}
const chosen = only ? recipes.filter((r) => only.includes(r.id)) : recipes;
const fingerprintFile = join(root, 'tests/fingerprints.json');
const fingerprints = existsSync(fingerprintFile) ? JSON.parse(readFileSync(fingerprintFile, 'utf8')) : {};
const nodePrints = {};
for (const { kind, id, file } of chosen) {
  const text = readFileSync(file, 'utf8'), bytes = Buffer.byteLength(text);
  let input;
  try { input = JSON.parse(text); } catch { fail(`${id}: recipe is JSON`); continue; }
  const problems = core.validate(input);
  check(!problems.length, `${id}: recipe is valid`, problems.join(' '));
  if (problems.length) continue;
  check(input.id === id && input.kind === kind, `${id}: sits at rocks/<kind>/<id>/recipe.json`, `rocks/${kind}/${id}`);
  check(bytes <= BUDGET.recipeBytes, `${id}: recipe size`, `${bytes} of ${BUDGET.recipeBytes} B`);

  // A recipe that gives a kit is checked piece by piece: each piece is held to every budget by itself.
  const names = core.kitOf(core.normalise(input)).map((k) => k.name);
  for (const piece of names) {
  const label = names.length > 1 ? `${id}/${piece}` : id;
  // Built twice: the same bytes, and (the least of the two) within the time.
  const times = [], rocks = [];
  for (let i = 0; i < 2; i++) { const t = performance.now(); rocks.push(core.build(input, { piece })); times.push(performance.now() - t); }
  const rock = rocks[0], print = core.fingerprint(rock), budget = BUDGET.size[rock.size], levels = rock.pieces[0].levels;
  if (piece === names[0]) nodePrints[id] = print;
  check(print === core.fingerprint(rocks[1]), `${label}: builds the same bytes twice`, print);
  if (update) fingerprints[label] = print;
  check(fingerprints[label] === print, `${label}: fingerprint as recorded`, fingerprints[label] === print ? print : `now ${print}, recorded ${fingerprints[label] ?? 'none'}: run with --update if the output was meant to change`);
  check(Math.min(...times) <= budget.buildMs, `${label}: full build time`, `${Math.round(Math.min(...times))} of ${budget.buildMs} ms (${rock.size})`);
  const previews = [];
  let preview;
  for (let i = 0; i < 4; i++) { const t = performance.now(); preview = core.build(input, { quality: 'preview', piece }); previews.push(performance.now() - t); }
  check(Math.min(...previews) <= BUDGET.previewMs, `${label}: preview build time`, `${Math.round(Math.min(...previews))} of ${BUDGET.previewMs} ms`);
  check(core.closed(preview.pieces[0].levels[0]).ok, `${label}: preview is closed`);

  check(levels.length === 4, `${label}: four levels of detail`, levels.map((l) => l.triangles).join(' / '));
  const span = (l) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < l.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], l.positions[i]); hi[i % 3] = Math.max(hi[i % 3], l.positions[i]); } return { lo, hi }; };
  const box0 = span(levels[0]), diagonal = Math.hypot(...box0.hi.map((v, a) => v - box0.lo[a]));
  levels.forEach((l, i) => {
    const c = core.closed(l);
    check(c.openEdges === 0 && c.sharedEdges === 0 && c.zeroTriangles === 0 && c.pinched === 0, `${label} level ${i}: watertight`, `${c.openEdges} open edges, ${c.sharedEdges} edges with more than two triangles, ${c.zeroTriangles} triangles without area, ${c.pinched} pinched vertices`);
    check(c.volume > 0, `${label} level ${i}: faces look outward`, `volume ${c.volume.toFixed(3)} m3`);
    check(l.triangles <= budget.triangles[i], `${label} level ${i}: triangles`, `${l.triangles} of ${budget.triangles[i]}`);
    const outline = core.silhouette(levels[0], l), b = span(l), moved = Math.max(...b.lo.map((v, a) => Math.abs(v - box0.lo[a])), ...b.hi.map((v, a) => Math.abs(v - box0.hi[a]))) / diagonal;
    check(outline >= BUDGET.outline[i], `${label} level ${i}: keeps the outline`, `${outline.toFixed(3)}, at least ${BUDGET.outline[i]}`);
    // (and its volume, within a twentieth of level 0's: a level may keep its outline from fourteen sides and still have lost a limb)
    if (i > 0) { const v0 = core.closed(levels[0]).volume; check(Math.abs(c.volume - v0) / v0 < 0.05, `${label} level ${i}: keeps its volume`, `${(100 * Math.abs(c.volume - v0) / v0).toFixed(1)}% from level 0's, under 5%`); }
    check(moved <= BUDGET.boundsShare, `${label} level ${i}: keeps its bounding box`, `moved ${(moved * 100).toFixed(2)}% of its diagonal, at most ${BUDGET.boundsShare * 100}%`);
    const m = l.maps;
    check(!!m && m.size === core.mapSize(rock.size, i) && core.mapSize(rock.size, 0) === budget.map, `${label} level ${i}: map size`, m ? `${m.size} px` : 'no maps');
    if (!m) return;
    check(m.overlap < 0.005, `${label} level ${i}: charts do not overlap`, `${(m.overlap * 100).toFixed(2)}% of covered texels claimed twice; ${l.charts} charts cover ${(m.cover * 100).toFixed(0)}% at ${l.density.toFixed(0)} px a metre`);
    let worst = 0, opaque = true;
    for (let t = 0; t < m.normal.length; t += 4) { const x = m.normal[t] / 127.5 - 1, y = m.normal[t + 1] / 127.5 - 1, z = m.normal[t + 2] / 127.5 - 1; worst = Math.max(worst, Math.abs(Math.hypot(x, y, z) - 1)); if (m.colour[t + 3] !== 255) opaque = false; }
    check(worst < 0.03 && opaque, `${label} level ${i}: maps are whole (unit normals, no empty texel)`, `normal length off by at most ${worst.toFixed(3)}`);
    for (let v = 0; v < l.uvs.length; v++) if (!(l.uvs[v] >= 0 && l.uvs[v] <= 1)) { fail(`${label} level ${i}: texture coordinates inside the map`); break; }
  });
  const bury = core.normalise(input).form.bury;
  check(rock.pieces[0].bounds.min[1] <= -bury + 1e-6, `${label}: reaches below its ground line`, `${(-rock.pieces[0].bounds.min[1]).toFixed(2)} m, at least ${bury} m`);
  const flat = core.flatShare(levels[0], rock.facts.planes);
  // (the floor is for angular rock. Rock weathered into corestones is rounded on purpose: its floor falls with `corestone`, to nothing at 1)
  // (and dripstone is grown, not broken: it has no flat faces to count)
  // (nor a landform, whose shape comes first and is as often rounded as not: its number is still printed)
  const flatFloor = input.kind === 'dripstone' || input.kind === 'landform' ? 0 : BUDGET.flatShare * (1 - (core.normalise(input).weather.corestone ?? 0));
  check(flat >= flatFloor, `${label}: flat faces along its beds and joints`, `${(flat * 100).toFixed(0)}% of level 0's surface, at least ${(flatFloor * 100).toFixed(0)}%`);

  // The GLB: within its size, readable, the same bytes twice.
  const out = await exporter.exportGLB(rock, input), again = await exporter.exportGLB(rock, input), low = await exporter.exportGLB(rock, input, { levels: [3] });
  check(out.glb.length <= budget.glb, `${label}: GLB size`, `${kb(out.glb.length)} of ${kb(budget.glb)}`);
  check(low.glb.length <= BUDGET.lowestBytes, `${label}: lowest level alone`, `${kb(low.glb.length)} of ${kb(BUDGET.lowestBytes)}`);
  check(Buffer.from(out.glb).equals(Buffer.from(again.glb)), `${label}: GLB is the same bytes twice`);
  try {
    const { json } = exporter.readGLB(out.glb);
    check(json.meshes.length === 4 && json.images.length === 16 && json.nodes[1].extensions.MSFT_lod.ids.length === 3, `${label}: GLB holds four levels, each with four pictures`);
  } catch (e) { fail(`${label}: GLB reads back`, String(e)); }
  }
}
if (update) { mkdirSync(dirname(fingerprintFile), { recursive: true }); writeFileSync(fingerprintFile, `${JSON.stringify(fingerprints, null, 2)}\n`); }

// A kit stood on the test slope covers it: scripts/cover.mjs stands each kit as stand() would and counts how much of
// the face shows as bare ground from in front. (The lowest row's ragged meeting with the ground is reported, not held to the limit.)
for (const { id, file } of chosen) {
  const input = JSON.parse(readFileSync(file, 'utf8'));
  if (core.validate(input).length || input.kind !== 'cliff' || core.kitOf(core.normalise(input)).length < 2) continue;
  const run = spawnSync(process.execPath, [join(root, 'scripts/cover.mjs'), id], { cwd: root, encoding: 'utf8' }), found = /over ([\d.]+)% of the face, ([\d.]+)% above the foot/.exec(run.stdout ?? '');
  if (run.status !== 0 || !found) { fail(`${id}: stood on the test slope`, (run.stderr || run.stdout || '').trim().split('\n').pop()); continue; }
  check(Number(found[2]) <= BUDGET.coverPercent, `${id}: stood on the test slope, it covers the face`, `ground shows over ${found[2]}% of the face above the foot, at most ${BUDGET.coverPercent}%; ${found[1]}% with the foot`);
}

// 5. The studio in a browser: each rock drawn, compared with its baseline; the script API; the browser's own build.
if (shots && chosen.length) {
  const { chromium } = await import('playwright');
  const { PNG } = await import('pngjs');
  const pixelmatch = (await import('pixelmatch')).default;
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' });
  const base = `http://localhost:${PORT}`;
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(base)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  check(up, 'the built studio is served', base);
  // (WebGPU on the software renderer, so the same picture whatever the machine's graphics card)
  let browser = null;
  try { browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); } catch (e) { fail('a browser to draw with', `${String(e).split('\n')[0]} (npx playwright install chromium)`); }
  if (up && browser) {
    mkdirSync(join(root, 'loop/shots'), { recursive: true });
    mkdirSync(join(root, 'tests/baseline'), { recursive: true });
    const taken = [];
    for (const { id } of chosen) {
      const context = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const page = await context.newPage(), errors = [], outside = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
      await page.goto(`${base}/?rock=${id}&shot`);
      const ready = await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 180000 }).then(() => page.evaluate(() => window.__ready === true), () => false);
      check(ready, `${id}: the studio builds and draws it`, ready ? '' : await page.evaluate(() => window.__failed ?? 'timed out'));
      if (ready) {
        const stats = await page.evaluate(() => window.cragStudio.stats());
        check(stats.fingerprint === nodePrints[id], `${id}: the browser's worker builds the same bytes as Node`, `${stats.fingerprint} and ${nodePrints[id]}`);
        check(stats.closed.length === 4 && stats.closed.every(Boolean), `${id}: the studio reports four closed levels`);
        // (the stage's canvas holds a WebGPU context and no other: a canvas gives out one kind only, so asking it
        // for WebGL 2 gives nothing if WebGPU drew it, and the other way about)
        const drew = await page.evaluate(() => { const c = document.querySelector('#stage canvas'); return c ? { webgpu: !!c.getContext('webgpu'), webgl: !!c.getContext('webgl2') || !!c.getContext('webgl') } : null; });
        check(!!drew && drew.webgpu && !drew.webgl, `${id}: drawn with WebGPU, not WebGL`, JSON.stringify(drew));
        const shot = await page.screenshot({ type: 'png' });
        writeFileSync(join(root, 'loop/shots', `${id}.png`), shot);
        taken.push({ id, shot });
        const baseline = join(root, 'tests/baseline', `${id}.png`);
        if (update || !existsSync(baseline)) { writeFileSync(baseline, shot); ok(`${id}: screenshot`, update ? 'baseline updated' : 'first baseline written'); }
        else {
          const a = PNG.sync.read(readFileSync(baseline)), b = PNG.sync.read(shot);
          if (a.width !== b.width || a.height !== b.height) fail(`${id}: screenshot`, 'a different size from its baseline');
          else { const share = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.12 }) / (a.width * a.height); check(share <= BUDGET.shotDiffShare, `${id}: screenshot`, `${(share * 100).toFixed(2)}% of pixels differ, at most ${BUDGET.shotDiffShare * 100}%`); }
        }
        // (the picture is not blank: the stage's middle differs from its corner)
        const p = PNG.sync.read(shot), at = (x, y) => { const i = (y * p.width + x) * 4; return p.data[i] + p.data[i + 1] + p.data[i + 2]; };
        let lit = 0;
        for (let y = 120; y < 440; y += 8) for (let x = 250; x < 550; x += 8) if (Math.abs(at(x, y) - at(222, 4)) > 24) lit++;
        check(lit > 100, `${id}: something is drawn on the stage`, `${lit} of 1,520 sample points differ from the background`);
        // The GLB's pictures open in the browser at the right sizes.
        const pictures = await page.evaluate(async () => {
          const glb = await window.cragStudio.exportGLB(), dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), n = dv.getUint32(12, true);
          const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + n))), bin = glb.subarray(20 + n + 8), out = [];
          for (const image of json.images) {
            const v = json.bufferViews[image.bufferView];
            try { const b = await createImageBitmap(new Blob([bin.slice(v.byteOffset, v.byteOffset + v.byteLength)], { type: image.mimeType })); out.push(b.width); } catch { out.push(0); }
          }
          return out;
        });
        check(pictures.length === 16 && pictures.every((w, i) => w === stats.maps[Math.floor(i / 4)]), `${id}: the GLB's pictures open in a browser`, pictures.join(' '));
        // The script API: an edit, and undo by setting it back.
        const edited = await page.evaluate(async () => {
          const s = window.cragStudio, before = s.stats().fingerprint, was = s.recipe().seed;
          await s.set('seed', was + 1);
          const changed = s.stats().fingerprint;
          await s.set('seed', was);
          let refused = false;
          try { await s.set('form.width', 9999); } catch { refused = true; }
          return { differs: changed !== before, back: s.stats().fingerprint === before, refused, list: s.list().length, shot: s.screenshot().length };
        });
        check(edited.differs && edited.back && edited.refused && edited.list > 0 && edited.shot > 1000, `${id}: the script API edits, restores, refuses a bad value and takes a picture`, JSON.stringify(edited));
      }
      check(!errors.length, `${id}: no page errors`, errors.slice(0, 3).join(' | '));
      check(!outside.length, `${id}: no requests outside the page's own origin`, outside.slice(0, 3).join(' '));
      await context.close();
    }
    // The page at a phone's size.
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.goto(`${base}/?rock=${chosen[0].id}&shot`);
      await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 180000 }).catch(() => {});
      const box = await page.locator('#stage').boundingBox(), wide = await page.evaluate(() => document.documentElement.scrollWidth);
      check(!!box && box.height >= 280 && wide <= 376, 'phone layout: the stage shows and nothing runs off the side', `stage ${Math.round(box?.height ?? 0)} px tall, page ${wide} px wide`);
      await context.close();
    }
    // A browser with no WebGPU: the studio says so, lists its recipes still, and throws nothing (the library gives
    // null there; it does not fall back to WebGL).
    {
      const context = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      await context.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/?rock=${chosen[0].id}&shot`);
      await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 180000 }).catch(() => {});
      const got = await page.evaluate(() => ({ canvas: !!document.querySelector('#stage canvas'), notice: document.querySelector('#stage .none')?.textContent ?? '', listed: window.cragStudio?.list?.().length ?? 0, failed: window.__failed ?? null }));
      check(!got.canvas && /WebGPU/.test(got.notice) && got.listed > 0 && !got.failed && !errors.length, 'without WebGPU: no stage, a notice, the recipes still listed, nothing thrown', JSON.stringify({ ...got, errors: errors.slice(0, 2) }));
      await context.close();
    }
    // A contact sheet of this run's pictures, for the review.
    if (taken.length) {
      const cols = Math.min(3, taken.length), rows = Math.ceil(taken.length / cols), sheet = new PNG({ width: cols * 900, height: rows * 640 });
      sheet.data.fill(8);
      taken.forEach(({ shot }, i) => { const p = PNG.sync.read(shot); PNG.bitblt(p, sheet, 0, 0, Math.min(900, p.width), Math.min(640, p.height), (i % cols) * 900, Math.floor(i / cols) * 640); });
      writeFileSync(join(root, 'loop/shots/latest.png'), PNG.sync.write(sheet));
      ok('contact sheet', 'loop/shots/latest.png');
    }
  }
  await browser?.close();
  server.kill();
}

const partial = [only ? `partial: ${chosen.length} of ${recipes.length}` : '', !shots && !only ? 'without the browser checks' : '', !units ? 'without the unit tests' : ''].filter(Boolean).join(', ');
console.log(failed ? `GATE FAILED (${failed})` : `GATE PASSED${partial ? ` (${partial})` : ''}`);
process.exit(failed ? 1 : 0);
