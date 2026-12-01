#!/usr/bin/env node
// Pictures and numbers from the studio's stone ground page (apps/studio/ground.html): each scene drawn with its stones and
// with the ground alone, and what each costs.
//   node scripts/ground.mjs <out-dir> [scene,scene,...]
// It needs the studio running (npm run dev, port 5211). For looking at a change and reading its cost; not a check.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const out = resolve(process.argv[2] ?? 'loop/shots/ground'), scenes = (process.argv[3] ?? 'gravel-lot,raked-gravel,dry-riverbed,shingle-beach,scree-slope').split(',');
mkdirSync(out, { recursive: true });
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const scene of scenes) {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 })).newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://localhost:5211/ground.html?scene=${scene}&shot`);
  await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 300000 });
  const failed = await page.evaluate(() => window.__failed);
  if (failed) { console.log(scene, 'failed:', failed); await page.close(); continue; }
  const got = await page.evaluate(() => { const g = window.cragGround; const withStones = g.screenshot(); g.stones(false); const bare = g.screenshot(); g.stones(true); return { withStones, bare, results: g.results(), facts: g.facts(), failed: window.__failed }; });
  if (got.failed) { console.log(scene, 'failed:', got.failed); continue; }
  writeFileSync(join(out, `${scene}.png`), Buffer.from(got.withStones.split(',')[1], 'base64'));
  writeFileSync(join(out, `${scene}_ground-alone.png`), Buffer.from(got.bare.split(',')[1], 'base64'));
  const [bare, full] = got.results;
  console.log(scene, JSON.stringify({ bakeMs: Math.round(got.facts.bakeMs), groundAlone: { calls: bare.calls, ms: +bare.ms.toFixed(2) }, withStones: { calls: full.calls, triangles: full.triangles, stood: full.stood, ms: +full.ms.toFixed(2) } }));
  await page.close();
}
await browser.close();
