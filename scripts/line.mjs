#!/usr/bin/env node
// The line bench (apps/bench/line.html) run and measured: a hundred basalt wall pieces loaded from pre-built files
// and drawn two ways, with the machine's graphics card. Prints draw calls, triangles and frame time for each, and
// saves a picture of each.
//   node scripts/line.mjs <out-dir> [copies]
// Needs the pre-built files first:  npm run build && npm run crag -- export rocks/cliff/basalt-kit/recipe.json -o out/basalt-kit
// It starts the bench's own dev server on port 5219 and stops it when done. For measuring a change; not a check.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.length < 3) { console.log('node scripts/line.mjs <out-dir> [copies]'); process.exit(1); }
const out = resolve(process.argv[2]), copies = Number(process.argv[3]) || 100, PORT = 5219;
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/bench'), stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${PORT}`;
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`${base}/line.html`)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { console.error('The bench did not start.'); process.exit(1); }
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
const asked = [];
page.on('pageerror', (e) => console.log('page error', e.message));
page.on('request', (r) => asked.push(r.url()));
await page.goto(`${base}/line.html?shot&copies=${copies}`);
await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 });
const failed = await page.evaluate(() => window.__failed);
if (failed) { console.error(failed); await browser.close(); process.exit(1); }
const results = await page.evaluate(() => window.cragLine.results()), loadMs = await page.evaluate(() => window.cragLine.loadMs());
console.log(`${copies} wall pieces from pre-built files, made ready in ${Math.round(loadMs)} ms; viewport 1440 x 900`);
for (const r of results) console.log(`  ${r.mode.padEnd(10)} ${String(r.calls).padStart(4)} draw calls  ${String(r.triangles).padStart(9)} triangles  ${r.ms.toFixed(2)} ms a frame${r.levels ? `  copies at each level: ${r.levels.join(' / ')}` : ''}`);
// (no worker was started and no request left the page's own origin: nothing was built, nothing fetched from elsewhere)
const workers = page.workers().length, outside = asked.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
console.log(`  workers started: ${workers}; requests outside the page's origin: ${outside.length}`);
for (const mode of ['objects', 'instanced']) {
  await page.evaluate((m) => window.cragLine.show(m), mode);
  const url = await page.evaluate(() => window.cragLine.screenshot());
  writeFileSync(join(out, `line_${mode}.png`), Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
server.kill();
