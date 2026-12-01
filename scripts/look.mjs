#!/usr/bin/env node
// Pictures of rocks by themselves, from several sides: the studio's stage, drawn with the machine's graphics card.
//   node scripts/look.mjs <out-dir> <id>[,<id>...] [turn,turn,...] [query]      (query "piece=tunnel&inside" adds pictures from within a cave piece) [query]
// Turns are in degrees (default 25,-50); query is added to the studio's address (kit shows a kit's pieces in a row,
// piece=nose one piece of it).
// It starts the studio's own dev server on port 5217 and stops it when done. For looking at a change; not a check.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.length < 4) { console.log('node scripts/look.mjs <out-dir> <id>[,<id>...] [turn,turn,...]'); process.exit(1); }
const out = resolve(process.argv[2]), ids = process.argv[3].split(','), turns = (process.argv[4] ?? '25,-50').split(',').map(Number), query = process.argv[5] ? `&${process.argv[5]}` : '', PORT = 5217;
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' });
process.on('exit', () => server.kill());
const base = `http://localhost:${PORT}`;
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(base)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { console.error('The studio did not start.'); process.exit(1); }
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const id of ids) {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 })).newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`${base}/?rock=${id}&shot${query}`);
  await page.waitForFunction(() => window.cragStudio?.stats?.() != null, null, { timeout: 400000 });
  const s = await page.evaluate(() => window.cragStudio.stats());
  console.log(id, JSON.stringify({ triangles: s.triangles, closed: s.closed, ms: Math.round(s.buildMs), glb: s.glbBytes, error: s.error }));
  // (with "inside" among the query's words: pictures from within a cave piece as well. For a kit, from in front of
  // the mouth and then from just inside each piece of the passage in turn, the last one as high as the rise before it
  // climbed; for one piece, from its front opening and from part way in.)
  if (query.includes('inside')) {
    const spots = query.includes('kit') ? [[6, 0], [-1, 0], [-9, 0], [-16.5, 0], [-24.5, 0], [-33, 0], [-41, 0], [-49, 'rise']] : query.includes('piece=mouth') ? [[5, 0], [1, 0]] : [[-0.4, 0], [-3, 0]];
    const lift = await page.evaluate(() => 0.5 * (window.cragStudio.recipe().form?.height ?? 3.2)).catch(() => 1.6);
    for (const [z, up] of spots) {
      const url = await page.evaluate(([at, high]) => window.cragStudio.inside(at, high), [z, up === 'rise' ? lift : 0]);
      writeFileSync(join(out, `${id}${query.replace(/[&=]/g, '_').replace('_inside', '')}_inside_${z}.png`), Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  for (const t of turns) {
    await page.evaluate((turn) => window.cragStudio.look({ turn, tilt: 8, zoom: 1.5 }), t);
    await page.waitForTimeout(200);
    const url = await page.evaluate(() => window.cragStudio.screenshot());
    writeFileSync(join(out, `${id}${query ? `_${process.argv[5].replace(/[^a-z0-9-]/gi, '-')}` : ''}_${t}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await page.close();
}
await browser.close();
process.exit(0);
