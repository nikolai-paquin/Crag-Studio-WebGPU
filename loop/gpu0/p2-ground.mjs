// M0 trial P2 (throwaway): the stone ground drawn by the present GLSL material and by the trial node material, side
// by side, with the share of pixels that differ and the time a frame takes.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { serve, root, GPU } from './serve.mjs'
const cases = (process.argv.find((a) => a.startsWith('--cases='))?.slice(8).split(';')) ?? ['gravel-lot', 'gravel-lot&eye=0.3,0.5,0.2&at=4,0,3', 'raked-gravel', 'tidal-shingle', 'gravel-lot&size=2048']
const server = await serve(), browser = await chromium.launch(GPU)
const png = (url) => PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'))
async function take(mode, c) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 600)) })
  await page.goto(`${server.url}/ground.html?mode=${mode}&id=${c}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { await context.close(); return { failed, errors } }
  const frame = await page.evaluate(() => window.trial.frame()), image = png(await page.evaluate(() => window.trial.shot()))
  await context.close()
  return { image, frame, errors }
}
for (const c of cases) {
  const gl = await take('gl', c), a = await take('gpu', c), name = c.replace(/[^a-z0-9]+/gi, '_')
  if (gl.failed || a.failed) { console.log(`${c}: FAILED gl=${gl.failed ?? 'ok'}\n gpu=${a.failed ?? 'ok'}`, a.errors.slice(0, 3)); continue }
  const both = new PNG({ width: 1400, height: 1600 })
  PNG.bitblt(gl.image, both, 0, 0, 1400, 800, 0, 0); PNG.bitblt(a.image, both, 0, 0, 1400, 800, 0, 800)
  writeFileSync(join(root, 'loop/gpu0/shots', `p2-${name}.png`), PNG.sync.write(both))
  const differ = pixelmatch(gl.image.data, a.image.data, null, 1400, 800, { threshold: 0.12 }) / (1400 * 800)
  console.log(`${c}: ${(100 * differ).toFixed(2)}% of pixels differ; frame gl ${gl.frame.toFixed(2)} ms, gpu ${a.frame.toFixed(2)} ms`)
  if (a.errors.length) console.log('   gpu console:', [...new Set(a.errors)].slice(0, 4))
}
await browser.close(); await server.close()
