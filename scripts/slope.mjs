#!/usr/bin/env node
// Pictures of a kit stood on the studio's test slope (apps/studio/slope.html), drawn with the machine's graphics card.
//   node scripts/slope.mjs <out-dir> [turn:tilt:zoom,...] [query]      (default views 62:14:2.6,20:10:4,95:8:5)
// It starts the studio's own dev server on port 5218 and stops it when done. For looking at a change; not a check.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.length < 3) { console.log('node scripts/slope.mjs <out-dir> [turn:tilt:zoom,...] [query]'); process.exit(1); }
const out = resolve(process.argv[2]), views = (process.argv[3] ?? '62:14:2.6,20:10:4,95:8:5').split(',').map((v) => v.split(':').map(Number)), query = process.argv[4] ? `&${process.argv[4]}` : '', PORT = 5218;
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${PORT}`;
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(base)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { console.error('The studio did not start.'); process.exit(1); }
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => console.log('page error', e.message));
await page.goto(`${base}/slope.html?shot${query}`);
await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 600000 });
if (!(await page.evaluate(() => window.__ready === true))) { console.error(await page.evaluate(() => window.__failed)); process.exit(1); }
console.log(await page.evaluate(() => document.getElementById('note').textContent));
for (const [turn, tilt, zoom] of views) {
  await page.evaluate((v) => window.cragSlope.look(v), { turn, tilt, zoom });
  await page.waitForTimeout(300);
  const url = await page.evaluate(() => window.cragSlope.screenshot());
  writeFileSync(join(out, `slope_${turn}_${tilt}_${zoom}.png`), Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
process.exit(0);
