#!/usr/bin/env node
// Pictures of one shape in several rocks: the studio's Rock type menu, driven by script.
//   node scripts/swap.mjs <out-dir> <shape-id> <rock-id>[,<rock-id>...] [turn]
// It needs the studio running (npm run dev, port 5211). For looking at a change; not a check.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
if (process.argv.length < 5) { console.log('node scripts/swap.mjs <out-dir> <shape-id> <rock-id>[,<rock-id>...] [turn]'); process.exit(1); }
const out = resolve(process.argv[2]), shape = process.argv[3], rocks = process.argv[4].split(','), turn = Number(process.argv[5] ?? 25);
mkdirSync(out, { recursive: true });
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 })).newPage();
await page.goto(`http://localhost:5211/?rock=${shape}&shot`);
await page.waitForFunction(() => window.cragStudio?.stats?.() != null, null, { timeout: 400000 });
for (const rock of rocks) {
  const got = await page.evaluate(async ([id, deg]) => { const s = window.cragStudio; await s.setRock(id); s.look?.(deg); const st = s.stats(); return { url: s.screenshot(), closed: st.closed, glb: st.glbBytes, name: s.rockTypes().find((t) => t.id === id)?.name ?? id }; }, [rock, turn]);
  writeFileSync(join(out, `${shape}_${rock}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  console.log(rock, JSON.stringify({ name: got.name, closed: got.closed, glbKB: Math.round(got.glb / 1024) }));
}
await browser.close();
