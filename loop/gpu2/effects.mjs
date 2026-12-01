// For looking: the stage's screen-space effects (packages/three/src/effects.ts) off (left) and on (right), the same
// rock at the same view, for each effect by itself and all three together.
// Writes loop/gpu2/effects/<case>_<effects>.png and prints, for each, the mean change of a pixel (of 255), how much
// lighter the picture is on average, the time a frame takes off and on (the card's work waited for), and draw calls.
// node loop/gpu2/effects.mjs [case,case] [bounce|smooth|reflections|all,...]
//   a case is rock:piece:light:wet:cut:zoom:turn:tilt (all but the rock may be left empty)
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { serve, root, GPU } from '../gpu0/serve.mjs'
const ALL = 'bounce,smooth,reflections'
const arg = (i) => (process.argv[i] && process.argv[i] !== '-' ? process.argv[i].split(',') : null)
const cases = arg(2) ?? ['boulder/amphibolite::studio', 'boulder/amphibolite::raking', 'cliff/canyon-kit:wall-a:daylight', 'boulder/amphibolite::studio:1', 'boulder/amphibolite::studio:1::2.5', 'cliff/canyon-kit:wall-a:daylight:1', 'boulder/clear-ice-block::studio', 'boulder/amphibolite::underwater', 'boulder/amphibolite::studio::cut']
const sets = (arg(3) ?? ['bounce', 'smooth', 'reflections', 'all']).map((s) => (s === 'all' ? ALL : s))
const out = join(root, 'loop/gpu2/effects'); mkdirSync(out, { recursive: true })
const server = await serve(5307), browser = await chromium.launch(GPU), W = 900, H = 640
try {
  for (const c of cases) {
    const [rock, piece, light, wet, cut, zoom, turn, tilt] = c.split(':')
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
    page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 400)) })
    const query = Object.entries({ rock, piece, light, wet, cut, zoom, turn, tilt }).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&')
    await page.goto(`${server.url}/effects.html?${query}`)
    await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 300000 })
    const failed = await page.evaluate(() => window.__failed)
    if (failed) { console.log(c, 'FAILED', failed); await context.close(); continue }
    const shoot = async (names) => { await page.evaluate((n) => window.trial.set(n), names); const ms = await page.evaluate(() => window.trial.frame()); const stats = await page.evaluate(() => window.trial.stats()); return { shot: PNG.sync.read(await page.screenshot({ type: 'png' })), ms, stats } }
    const off = await shoot('')
    console.log(`${c}  (off: ${off.ms.toFixed(2)} ms a frame, ${off.stats.calls} draw calls)`)
    for (const names of sets) {
      const on = await shoot(names)
      const both = new PNG({ width: W * 2, height: H }); PNG.bitblt(off.shot, both, 0, 0, W, H, 0, 0); PNG.bitblt(on.shot, both, 0, 0, W, H, W, 0)
      writeFileSync(join(out, `${c.replace(/[/:.]/g, '_')}__${names === ALL ? 'all' : names}.png`), PNG.sync.write(both))
      let sum = 0, bias = 0, most = 0, corner = 0
      for (let i = 0; i < off.shot.data.length; i += 4) for (let k = 0; k < 3; k++) { const d = on.shot.data[i + k] - off.shot.data[i + k]; sum += Math.abs(d); bias += d; most = Math.max(most, Math.abs(d)) }
      // (the top left corner is bare page unless the canvas has lost its transparency, or is under water)
      for (let k = 0; k < 3; k++) corner = Math.max(corner, Math.abs(on.shot.data[(4 * W + 4) * 4 + k] - off.shot.data[(4 * W + 4) * 4 + k]))
      console.log(`  ${(names === ALL ? 'all' : names).padEnd(12)} mean change ${(sum / (W * H * 3)).toFixed(2)} of 255, lighter by ${(bias / (W * H * 3)).toFixed(2)}, most ${most}; corner changes by ${corner}; frame ${on.ms.toFixed(2)} ms (off ${off.ms.toFixed(2)}); ${on.stats.calls} draw calls`)
    }
    // (and back to none: the picture must be the one it started as)
    const back = await shoot(''); let same = 0
    for (let i = 0; i < off.shot.data.length; i++) same = Math.max(same, Math.abs(back.shot.data[i] - off.shot.data[i]))
    console.log(`  off again: greatest difference from the first off picture ${same} of 255`)
    if (errors.length) console.log('  console:', [...new Set(errors)].slice(0, 6))
    await context.close()
  }
} finally { await browser.close(); await server.close() }
