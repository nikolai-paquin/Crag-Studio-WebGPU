// M0 trial P1 + P3 (throwaway): the same rock and view drawn by the present WebGL stage and by the trial WebGPU
// stage, saved side by side, with the share of pixels that differ; the WebGPU picture taken twice to see whether it
// holds still; and the time each takes.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { serve, root, GPU, SOFT } from './serve.mjs'
const soft = process.argv.includes('--soft'), launch = soft ? SOFT : GPU, tag = soft ? 'soft' : 'metal'
const cases = (process.argv.find((a) => a.startsWith('--cases='))?.slice(8).split(',')) ?? ['boulder/amphibolite:studio', 'boulder/amphibolite:raking', 'boulder/amphibolite:underwater', 'boulder/amphibolite:studio:cut', 'boulder/clear-ice-block:studio', 'boulder/amphibolite:daylight']
const server = await serve(), browser = await chromium.launch(launch)
const png = (url) => PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'))
const share = (a, b) => a.width === b.width && a.height === b.height ? pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.12 }) / (a.width * a.height) : NaN
async function take(mode, c) {
  const [rock, light, cut] = c.split(':'), t = performance.now()
  const context = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage()
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) })
  await page.goto(`${server.url}/stage.html?mode=${mode}&rock=${rock}&light=${light}${cut ? '&cut=1' : ''}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 60000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { await context.close(); return { failed, errors } }
  const url = await page.evaluate(() => window.trial.shot()), frame = await page.evaluate(() => window.trial.frame()), stats = await page.evaluate(() => window.trial.stats)
  const shot = PNG.sync.read(await page.screenshot({ type: 'png' }))
  await context.close()
  return { image: png(url), shot, frame, stats, ms: performance.now() - t, errors }
}
for (const c of cases) {
  const name = c.replace(/[/:]/g, '_'), gl = await take('gl', c), a = await take('gpu', c), b = await take('gpu', c)
  if (gl.failed || a.failed || b.failed) { console.log(`${c}: FAILED gl=${gl.failed ?? 'ok'} gpu=${a.failed ?? b.failed ?? 'ok'}`, [...new Set([...gl.errors, ...a.errors])].slice(0, 4)); continue }
  const both = new PNG({ width: gl.image.width * 2, height: gl.image.height })
  PNG.bitblt(gl.shot, both, 0, 0, gl.shot.width, gl.shot.height, 0, 0); PNG.bitblt(a.shot, both, 0, 0, a.shot.width, a.shot.height, gl.shot.width, 0)
  writeFileSync(join(root, 'loop/gpu0/shots', `p3-${tag}-${name}.png`), PNG.sync.write(both))
  console.log(`${c} [${tag}]: gl against gpu ${(100 * share(gl.shot, a.shot)).toFixed(2)}% of the page differs; gpu twice ${(100 * share(a.shot, b.shot)).toFixed(3)}%; frame gl ${gl.frame.toFixed(2)} ms, gpu ${a.frame.toFixed(2)} ms; calls gl ${gl.stats.calls} gpu ${a.stats.calls}; whole shot gl ${Math.round(gl.ms)} ms, gpu ${Math.round(a.ms)} ms`)
  const notes = [...new Set(a.errors)].slice(0, 5); if (notes.length) console.log('   gpu console:', notes)
}
await browser.close(); await server.close()
