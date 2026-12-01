// M1 (for looking): the views the gate's baselines do not cover (other lightings, the whole rock uncut, clear ice),
// drawn by the ported stage, each beside the same view drawn by the adapter as it was on WebGL (loop/gpu1/webgl-ref,
// copied out of `main`). Writes loop/gpu1/views/<case>.png and prints the share of pixels that differ.
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { serve, root, GPU } from '../gpu0/serve.mjs'
const cases = (process.argv[2]?.split(',')) ?? ['boulder/amphibolite:studio', 'boulder/amphibolite:raking', 'boulder/amphibolite:underwater', 'boulder/amphibolite:studio:cut', 'boulder/clear-ice-block:studio', 'boulder/amphibolite:daylight']
mkdirSync(join(root, 'loop/gpu1/views'), { recursive: true })
const server = await serve(5292), browser = await chromium.launch(GPU)
async function take(mode, c) {
  const [rock, light, cut] = c.split(':')
  const context = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 400)) })
  await page.goto(`${server.url}/stage.html?mode=${mode}&rock=${rock}&light=${light}${cut ? '&cut=1' : ''}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 60000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { console.log(c, mode, 'FAILED', failed, errors.slice(0, 3)); await context.close(); return null }
  await page.evaluate(() => window.trial.shot())
  const shot = PNG.sync.read(await page.screenshot({ type: 'png' }))
  await context.close()
  return shot
}
for (const c of cases) {
  const name = c.replace(/[/:]/g, '_'), old = await take('gl', c), shot = await take('gpu', c)
  if (!old || !shot) continue
  const both = new PNG({ width: 1800, height: 640 }); PNG.bitblt(old, both, 0, 0, 900, 640, 0, 0); PNG.bitblt(shot, both, 0, 0, 900, 640, 900, 0)
  writeFileSync(join(root, 'loop/gpu1/views', `${name}.png`), PNG.sync.write(both))
  console.log(`${c}: ${(100 * pixelmatch(old.data, shot.data, null, 900, 640, { threshold: 0.12 }) / (900 * 640)).toFixed(2)}% differ`)
}
await browser.close(); await server.close()
