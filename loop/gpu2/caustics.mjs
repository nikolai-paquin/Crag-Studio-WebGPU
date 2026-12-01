// For looking: the caustics as they were (a picture the page rewrote every frame, loop/gpu2/caustics-before.ts, the
// file as it stood before) on the left, and as they are (worked out on the graphics card, packages/three/src/
// caustics.ts) on the right: the same rock on the stage under water, at the same times.
// Writes loop/gpu2/caustics/<rock>_<time>.png (before | now | where they differ, eight times over) and prints, for
// each, the mean and the greatest difference of a pixel (of 255) and the share of pixels more than 8 apart; then
// the page's own time for an update() and the time of a whole moving frame, before and now.
// ('own', the stage's own light, is a looser comparison than the timed ones: the stage no longer asks for a picture
// 512 pixels a side, so the old file handed to it there draws its default of 256. The page's own lights ask for 512,
// which is what the stage had.)
// node loop/gpu2/caustics.mjs [rock[:piece],rock] [time,time]      ('own' is the stage's own light, at time 0)
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { root, GPU } from '../gpu0/serve.mjs'
const arg = (i) => (process.argv[i] && process.argv[i] !== '-' ? process.argv[i].split(',') : null)
const rocks = arg(2) ?? ['boulder/amphibolite', 'cliff/canyon-kit:wall-a'], times = arg(3) ?? ['own', '0', '3.7', '4100']
const out = join(root, 'loop/gpu2/caustics'); mkdirSync(out, { recursive: true })
// (the trial pages' server, as loop/gpu0/serve.mjs makes it; `before` hands the adapter the old caustics file)
const serve = async (port, before) => {
  const old = resolve(root, 'loop/gpu2/caustics-before.ts')
  const server = await createServer({
    configFile: false, root: resolve(root, 'loop/gpu0/web'), logLevel: 'warn', define: { __ROOT__: JSON.stringify(root) },
    plugins: before ? [{ name: 'caustics-before', enforce: 'pre', resolveId(source, importer) { if (source === './caustics' && importer && importer.includes('packages/three/src/')) return old } }] : [],
    resolve: { alias: { '@crag/core': resolve(root, 'packages/core/src/index.ts'), '@crag/three': resolve(root, 'packages/three/src/index.ts') } },
    server: { port, strictPort: true, fs: { allow: [root] } },
    optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl', 'three/examples/jsm/environments/RoomEnvironment.js'] },
    cacheDir: resolve(root, `loop/gpu2/caustics/.vite-${before ? 'before' : 'now'}`),
  })
  await server.listen()
  return { url: `http://localhost:${port}`, close: () => server.close() }
}
const was = await serve(5321, true), now = await serve(5322, false), browser = await chromium.launch(GPU), W = 900, H = 640
try {
  for (const r of rocks) {
    const [rock, piece] = r.split(':'), shots = {}, numbers = {}
    for (const [name, server] of [['before', was], ['now', now]]) {
      const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
      page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 400)) })
      await page.goto(`${server.url}/caustics.html?rock=${rock}${piece ? `&piece=${piece}` : ''}`)
      await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 600000 })
      const failed = await page.evaluate(() => window.__failed)
      if (failed) { console.log(r, name, 'FAILED', failed); await context.close(); continue }
      shots[name] = {}
      for (const t of times) { await page.evaluate((t) => (t === 'own' ? window.trial.own() : window.trial.at(Number(t))), t); shots[name][t] = PNG.sync.read(await page.screenshot({ type: 'png' })) }
      // (timed three times over; the least is the one least disturbed by the machine's other work)
      const update = [], frame = []
      for (let i = 0; i < 3; i++) { update.push(await page.evaluate(() => window.trial.update())); frame.push(await page.evaluate(() => window.trial.frame())) }
      numbers[name] = { update: Math.min(...update), frame: Math.min(...frame), map: await page.evaluate(() => window.trial.hasMap()), node: await page.evaluate(() => window.trial.hasNode()) }
      if (errors.length) console.log(`  ${name} console:`, [...new Set(errors)].slice(0, 6))
      await context.close()
    }
    if (!shots.before || !shots.now) continue
    console.log(r)
    const differ = (a, b, draw) => { let sum = 0, most = 0, over = 0; for (let i = 0; i < a.data.length; i += 4) { let d = 0; for (let k = 0; k < 3; k++) { const e = Math.abs(a.data[i + k] - b.data[i + k]); sum += e; d = Math.max(d, e) } most = Math.max(most, d); if (d > 8) over++; if (draw) { draw.data[i] = draw.data[i + 1] = draw.data[i + 2] = Math.min(255, d * 8); draw.data[i + 3] = 255 } } return `mean ${(sum / (W * H * 3)).toFixed(3)} of 255, most ${most}, ${(100 * over / (W * H)).toFixed(2)}% of pixels more than 8 apart` }
    for (const t of times) {
      const a = shots.before[t], b = shots.now[t], d = new PNG({ width: W, height: H }), all = new PNG({ width: W * 3, height: H })
      console.log(`  time ${t.padEnd(5)} before against now: ${differ(a, b, d)}`)
      PNG.bitblt(a, all, 0, 0, W, H, 0, 0); PNG.bitblt(b, all, 0, 0, W, H, W, 0); PNG.bitblt(d, all, 0, 0, W, H, 2 * W, 0)
      writeFileSync(join(out, `${r.replace(/[/:.]/g, '_')}_${t.replace('.', '-')}.png`), PNG.sync.write(all))
    }
    // (for scale: how much the same pictures differ when the water has merely moved on)
    const ts = times.filter((t) => t !== 'own')
    if (ts.length > 1) console.log(`  for scale, now at time ${ts[0]} against now at time ${ts[1]}: ${differ(shots.now[ts[0]], shots.now[ts[1]])}`)
    if (times.includes('own') && times.includes('0')) console.log(`  now, the stage's own light against the page's at time 0: ${differ(shots.now.own, shots.now['0'])}`)
    for (const name of ['before', 'now']) console.log(`  ${name.padEnd(6)} update() ${numbers[name].update.toFixed(5)} ms of the page's time; a moving frame ${numbers[name].frame.toFixed(2)} ms; light has a map: ${numbers[name].map}, a colour node: ${numbers[name].node}`)
  }
} finally { await browser.close(); await was.close(); await now.close() }
