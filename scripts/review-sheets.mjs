#!/usr/bin/env node
// Review sheets: the same fixed views every round, so one review can be set beside the last. Each row is one place
// in Terrain's first canyon seen from walking height: a reference photograph (a grey "no reference" tile until the
// owner has approved some), the land as Terrain alone draws it, and the same view with Crag's pieces stood on it.
// The last row is the pieces by themselves, from the gate's baselines.
// It starts the canyon bench's own dev server (port 5216), draws with the machine's graphics card (the land is half
// a million triangles: the software renderer the gate uses would take minutes a frame), and writes to
// loop/shots/review/: views/<name>-{land,rock}.png, review-m<N>.png and index.json.
//   node scripts/review-sheets.mjs [--milestone 1] [--spots 6] [--light noon]
// Adapted from Foliage's review-sheets.mjs (same author, MIT), much shortened.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
if (process.argv.includes('--help')) { console.log('node scripts/review-sheets.mjs [--milestone 1] [--spots 6] [--light noon]'); process.exit(0); }
const milestone = arg('--milestone', '1'), most = Number(arg('--spots', '6')), light = arg('--light', 'noon'), PORT = 5216;
const out = join(root, 'loop/shots/review'), views = join(out, 'views');
mkdirSync(views, { recursive: true });

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/bench'), stdio: 'ignore' });
const base = `http://localhost:${PORT}`;
const stop = () => server.kill();
process.on('exit', stop);
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(base)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { console.error('The bench did not start.'); process.exit(1); }

const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async (query) => {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`${base}/?shot&light=${light}${query}`);
  await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 600000 });
  if (!(await page.evaluate(() => window.__ready === true))) throw new Error(await page.evaluate(() => window.__failed));
  return page;
};
const rock = await open('');
const all = await rock.evaluate(() => window.cragBench.spots()), stats = await rock.evaluate(() => { const s = window.cragBench.stats(); return { cliffs: s.cliffs, boulders: s.boulders, lifted: s.lifted }; });
// (a spread of the places: every cliff's three views in turn, then the boulders)
const spots = [...all.filter((s) => s.name.endsWith('face')), ...all.filter((s) => s.name.startsWith('boulder')), ...all.filter((s) => s.name.endsWith('along')), ...all.filter((s) => s.name.endsWith('near'))].slice(0, most);
const land = await open('&pieces=none');
const shoot = async (page, spot, file) => {
  await page.evaluate((s) => window.cragBench.look(s), spot);
  await page.waitForTimeout(400);
  await page.evaluate((s) => window.cragBench.look(s), spot);
  writeFileSync(file, await page.screenshot({ type: 'png' }));
};
const rows = [];
for (const spot of spots) {
  const a = join(views, `${spot.name}-land.png`), b = join(views, `${spot.name}-rock.png`);
  await shoot(land, spot, a);
  await shoot(rock, spot, b);
  const reference = join(root, 'reference', `${spot.name}.jpg`);
  rows.push({ name: spot.name, spot, land: a, rock: b, reference: existsSync(reference) ? reference : null });
  console.log(`drew ${spot.name}`);
}

// The sheet: laid out as a page and photographed, so it can carry captions.
const data = (file) => `data:image/${file.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${readFileSync(file).toString('base64')}`;
// (the kit's row is drawn beforehand by: node scripts/look.mjs loop/shots/kit canyon-kit 15,-40 kit)
const pieces = [...['sandstone-boulder', 'canyon-kit'].map((id) => join(root, 'tests/baseline', `${id}.png`)), join(root, 'loop/shots/kit/canyon-kit_kit_15.png')].filter(existsSync);
let commit = 'no commit';
try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim() + (execSync('git status --porcelain', { cwd: root }).toString().trim() ? ' DIRTY' : ''); } catch { /* not a repo */ }
const tile = (src, caption) => `<figure>${src ? `<img src="${src}">` : '<div class="none">no reference<br><small>none listed or fetched: waiting on the owner</small></div>'}<figcaption>${caption}</figcaption></figure>`;
const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; padding: 16px; background: #08090a; color: #f7f8f8; font: 13px/1.5 Inter, -apple-system, system-ui, sans-serif; width: 1480px; }
  h1 { font-size: 15px; margin: 0 0 4px; } p { margin: 0 0 12px; color: #8a8f98; }
  .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
  figure { margin: 0; } img, .none { display: block; width: 100%; aspect-ratio: 960 / 600; object-fit: cover; border-radius: 4px; }
  .none { display: grid; place-content: center; text-align: center; background: #16171a; color: #5c6068; } small { font-size: 11px; }
  figcaption { color: #8a8f98; font-size: 12px; padding: 2px 2px 0; } b { color: #cf7a5c; font-weight: 500; }
</style>
<h1>Crag review sheet, M${milestone}: Terrain's first canyon from walking height or a little above it (${light} light)</h1>
<p>${stats.cliffs} cliff pieces and ${stats.boulders} boulders stood within reach. Terrain's drawn surface stands up to ${stats.lifted.toFixed(1)} m off its height grid on steep rock. Commit ${commit}.</p>
${rows.map((r) => `<div class="row">${tile(r.reference ? data(r.reference) : null, `<b>${r.name}</b> · reference`)}${tile(data(r.land), 'the land as Terrain alone draws it')}${tile(data(r.rock), `with Crag's pieces · x ${r.spot.x.toFixed(0)}, z ${r.spot.z.toFixed(0)}, facing ${r.spot.turn.toFixed(0)}°${r.spot.lift ? `, eye ${r.spot.lift} m above walking height` : ''}`)}</div>`).join('\n')}
${pieces.length ? `<div class="row">${pieces.map((p) => tile(data(p), p.includes('_kit_') ? 'the kit in a row in the studio: wall-a, wall-b, nose' : `the piece by itself, in the studio: ${p.split('/').pop().replace('.png', '')}`)).join('')}</div>` : ''}`;
const sheetPage = await (await browser.newContext({ viewport: { width: 1512, height: 900 }, deviceScaleFactor: 1 })).newPage();
await sheetPage.setContent(html);
const sheet = join(out, `review-m${milestone}.png`);
writeFileSync(sheet, await sheetPage.screenshot({ type: 'png', fullPage: true }));
writeFileSync(join(out, 'index.json'), `${JSON.stringify({ milestone, light, commit, stats, rows: rows.map((r) => ({ name: r.name, spot: r.spot, land: r.land.replace(`${root}/`, ''), rock: r.rock.replace(`${root}/`, ''), reference: r.reference })) }, null, 2)}\n`);
console.log(`wrote ${sheet.replace(`${root}/`, '')}`);
await browser.close();
stop();
process.exit(0);
