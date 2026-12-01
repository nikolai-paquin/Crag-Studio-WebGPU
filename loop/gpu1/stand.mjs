// M1 (for looking): the foot blend and the fade between levels, the WebGL adapter (above) against the port (below).
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { serve, root, GPU } from '../gpu0/serve.mjs'
mkdirSync(join(root, 'loop/gpu1/views'), { recursive: true })
const server = await serve(5294), browser = await chromium.launch(GPU), W = 1200, H = 600
async function take(mode, what) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 500)) })
  await page.goto(`${server.url}/stand.html?mode=${mode}&what=${what}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 60000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { console.log(what, mode, 'FAILED', failed.slice(0, 600), errors.slice(0, 3)); await context.close(); return null }
  const image = PNG.sync.read(Buffer.from((await page.evaluate(() => window.trial.shot())).split(',')[1], 'base64')), drawn = await page.evaluate(() => window.drawn?.())
  if (errors.length) console.log(what, mode, 'console:', [...new Set(errors)].slice(0, 3))
  await context.close()
  return { image, drawn }
}
for (const what of ['foot', 'fade']) {
  const a = await take('gl', what), b = await take('gpu', what)
  if (!a || !b) continue
  const both = new PNG({ width: W, height: H * 2 }); PNG.bitblt(a.image, both, 0, 0, W, H, 0, 0); PNG.bitblt(b.image, both, 0, 0, W, H, 0, H)
  writeFileSync(join(root, 'loop/gpu1/views', `${what}.png`), PNG.sync.write(both))
  console.log(`${what}: ${(100 * pixelmatch(a.image.data, b.image.data, null, W, H, { threshold: 0.12 }) / (W * H)).toFixed(2)}% differ`, a.drawn ? `copies at each level: was ${a.drawn.join('/')}, now ${b.drawn.join('/')}` : '')
}
// M3: the choosing on the graphics card against the page's own, the same picture and the same copies, and the time.
async function card(query) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 700)) })
  await page.goto(`${server.url}/stand.html?mode=gpu&what=fade${query}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { console.log(query, 'FAILED', failed.slice(0, 900), errors.slice(0, 3)); await context.close(); return null }
  const frames = await page.evaluate(() => window.trial.frames()), image = PNG.sync.read(Buffer.from((await page.evaluate(() => window.trial.shot())).split(',')[1], 'base64'))
  await page.waitForTimeout(300)
  const drawn = await page.evaluate(() => { window.trial.shot(); return window.drawn() })
  if (errors.length) console.log(query, 'console:', [...new Set(errors)].slice(0, 3))
  await context.close()
  return { image, frames, drawn }
}
for (const n of (process.argv[2] ?? '0,1000,10000,100000').split(',')) {
  const q = (Number(n) ? `&n=${n}` : '') + (process.argv[3] ? `&${process.argv[3]}` : ''), a = await card(q), b = await card(`${q}&card`)
  if (!a || !b) continue
  const both = new PNG({ width: W, height: H * 2 }); PNG.bitblt(a.image, both, 0, 0, W, H, 0, 0); PNG.bitblt(b.image, both, 0, 0, W, H, 0, H)
  writeFileSync(join(root, 'loop/gpu1/views', `many-${n}${process.argv[3] ? '-' + process.argv[3] : ''}.png`), PNG.sync.write(both))
  console.log(`${Number(n) || 40} copies: ${(100 * pixelmatch(a.image.data, b.image.data, null, W, H, { threshold: 0.12 }) / (W * H)).toFixed(2)}% of pixels differ; copies at each level: page ${a.drawn.join('/')}, card ${b.drawn.join('/')}; the page's own work ${a.frames.page.toFixed(2)} ms against ${b.frames.page.toFixed(2)} ms; a frame ${a.frames.whole.toFixed(2)} ms against ${b.frames.whole.toFixed(2)} ms`)
}
await browser.close(); await server.close()
