// For looking: close-up detail off (left) and on (right), the same rock at the same view, at several distances.
// Writes loop/gpu2/close/<case>.png and prints the share of pixels that differ and the time a frame takes.
// node loop/gpu2/close.mjs [rock:piece:light:zoom:turn:tilt,...] [soft] [relief|grain]  (the last: only that one on)
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { serve, root, GPU, SOFT } from '../gpu0/serve.mjs'
const cases = (process.argv[2] && process.argv[2] !== 'soft' ? process.argv[2].split(',') : ['boulder/amphibolite::studio:1', 'boulder/amphibolite::studio:4', 'boulder/amphibolite::raking:10', 'cliff/canyon-kit:wall-a:raking:1', 'cliff/canyon-kit:wall-a:raking:8', 'cliff/canyon-kit:wall-a:raking:30', 'boulder/pebble::studio:6'])
mkdirSync(join(root, 'loop/gpu2/close'), { recursive: true })
const server = await serve(5293), browser = await chromium.launch(process.argv.includes('soft') ? SOFT : GPU), W = 900, H = 640
async function take(c, how) {
  const [rock, piece, light, zoom, turn, tilt] = c.split(':')
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 600)) })
  await page.goto(`${server.url}/close.html?rock=${rock}${piece ? `&piece=${piece}` : ''}&light=${light || 'studio'}&zoom=${zoom || 1}${turn ? `&turn=${turn}` : ''}${tilt ? `&tilt=${tilt}` : ''}&${how}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed || errors.length) console.log(c, how, failed ? 'FAILED ' + failed : '', errors.slice(0, 3))
  if (failed) { await context.close(); return null }
  const ms = await page.evaluate(() => window.trial.frame())
  const shot = PNG.sync.read(await page.screenshot({ type: 'png' }))
  await context.close()
  return { shot, ms }
}
for (const c of cases) {
  const only = process.argv.find((a) => a === 'relief' || a === 'grain'), off = await take(c, 'relief=0&grain=0'), on = await take(c, only === 'relief' ? 'relief=1&grain=0' : only === 'grain' ? 'relief=0&grain=1' : 'relief=1&grain=1')
  if (!off || !on) continue
  const both = new PNG({ width: W * 2, height: H }); PNG.bitblt(off.shot, both, 0, 0, W, H, 0, 0); PNG.bitblt(on.shot, both, 0, 0, W, H, W, 0)
  writeFileSync(join(root, 'loop/gpu2/close', `${c.replace(/[/:]/g, '_')}${only ? '_' + only : ''}.png`), PNG.sync.write(both))
  let sum = 0, bias = 0; for (let i = 0; i < off.shot.data.length; i += 4) for (let k = 0; k < 3; k++) { const d = on.shot.data[i + k] - off.shot.data[i + k]; sum += Math.abs(d); bias += d }
  console.log(`  mean change ${(sum / (W * H * 3)).toFixed(2)} of 255, mean lighter by ${(bias / (W * H * 3)).toFixed(2)}`)
  console.log(`${c}: ${(100 * pixelmatch(off.shot.data, on.shot.data, null, W, H, { threshold: 0.12 }) / (W * H)).toFixed(2)}% differ; frame ${off.ms.toFixed(2)} ms off, ${on.ms.toFixed(2)} ms on`)
}
await browser.close(); await server.close()
