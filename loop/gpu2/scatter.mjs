// For looking: the stones stood on a stone ground with the page choosing them (createScatter() as it is by default,
// left) and with the graphics card choosing them (its `compute` option, right), on the studio's ground page
// (apps/studio/ground.html, with &card for the second), at the same places along the walk.
// Writes loop/gpu2/scatter/<ground>_<place>.png (page | card | where they differ, eight times over) and prints, for
// each, the stones stood both ways, the mean and greatest difference of a pixel (of 255) and the share of pixels
// more than 8 apart; then, both ways, the time of a frame with the eye walking (the card's work waited for), the
// draw calls three counts (it does not count a draw whose arguments are a buffer on the card, which with &card is
// every draw of stones: two for each kind, and two more where they cast shadows), and the page's own time for
// standing the stones once.
// node loop/gpu2/scatter.mjs [ground,ground] [place,place]      (a place is metres along the walk)
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { root, GPU } from '../gpu0/serve.mjs'
const arg = (i) => (process.argv[i] && process.argv[i] !== '-' ? process.argv[i].split(',') : null)
const grounds = arg(2) ?? ['shingle-beach', 'dry-riverbed', 'scree-slope', 'cobble-seabed'], places = (arg(3) ?? ['0', '37.3', '121']).map(Number)
const out = join(root, 'loop/gpu2/scatter'); mkdirSync(out, { recursive: true })
// (the studio itself, served as `npm run dev` serves it, on a port of this script's own)
const server = await createServer({ root: resolve(root, 'apps/studio'), configFile: resolve(root, 'apps/studio/vite.config.ts'), logLevel: 'warn', server: { port: 5323, strictPort: true }, cacheDir: resolve(root, 'loop/gpu2/scatter/.vite') })
await server.listen()
const browser = await chromium.launch(GPU)
try {
  for (const ground of grounds) {
    const got = {}
    for (const mode of ['page', 'card']) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
      page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 400)) })
      await page.goto(`http://localhost:5323/ground.html?scene=${ground}&shot${mode === 'card' ? '&card' : ''}`)
      await page.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 900000 })
      const failed = await page.evaluate(() => window.__failed)
      if (failed) { console.log(ground, mode, 'FAILED', failed); await context.close(); continue }
      const shots = [], stood = []
      for (const z of places) {
        const url = await page.evaluate((z) => { window.cragGround.at(z); return window.cragGround.screenshot() }, z)
        shots.push(PNG.sync.read(Buffer.from(url.split(',')[1], 'base64')))
        // (the card's count comes back a few frames late)
        await page.waitForTimeout(400); stood.push(await page.evaluate(() => window.cragGround.stood()))
      }
      // (timed three times over; the least is the one least disturbed by the machine's other work)
      const frames = [], stands = [], slow = []; let calls = 0, walking = 0
      for (let i = 0; i < 3; i++) { const [, full] = await page.evaluate(() => window.cragGround.bench()); frames.push(full.ms); calls = full.calls; walking = full.stood; stands.push(await page.evaluate(() => window.cragGround.stand())); slow.push(await page.evaluate(() => window.cragGround.stand(200, 0.051))) }
      got[mode] = { shots, stood, frame: Math.min(...frames), stand: Math.min(...stands), slow: Math.min(...slow), calls, walking, kinds: (await page.evaluate(() => window.cragGround.facts())).kinds }
      if (errors.length) console.log(`  ${mode} console:`, [...new Set(errors)].slice(0, 6))
      await context.close()
    }
    if (!got.page || !got.card) continue
    console.log(`${ground} (${got.page.kinds} kinds of stone)`)
    places.forEach((z, n) => {
      const a = got.page.shots[n], b = got.card.shots[n], W = a.width, H = a.height, d = new PNG({ width: W, height: H }), all = new PNG({ width: W * 3, height: H })
      let sum = 0, most = 0, over = 0
      for (let i = 0; i < a.data.length; i += 4) { let e = 0; for (let k = 0; k < 3; k++) { const x = Math.abs(a.data[i + k] - b.data[i + k]); sum += x; e = Math.max(e, x) } most = Math.max(most, e); if (e > 8) over++; d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.min(255, e * 8); d.data[i + 3] = 255 }
      console.log(`  at ${String(z).padEnd(5)} stones stood: page ${got.page.stood[n]}, card ${got.card.stood[n]}; pixels: mean ${(sum / (W * H * 3)).toFixed(3)} of 255, most ${most}, ${(100 * over / (W * H)).toFixed(3)}% more than 8 apart`)
      PNG.bitblt(a, all, 0, 0, W, H, 0, 0); PNG.bitblt(b, all, 0, 0, W, H, W, 0); PNG.bitblt(d, all, 0, 0, W, H, 2 * W, 0)
      writeFileSync(join(out, `${ground}_${String(z).replace('.', '-')}.png`), PNG.sync.write(all))
    })
    for (const mode of ['page', 'card']) console.log(`  ${mode}: a walking frame ${got[mode].frame.toFixed(2)} ms, ${got[mode].calls} draw calls, ${got[mode].walking} stones stood; standing them once takes ${got[mode].stand.toFixed(4)} ms of the page's time walking 0.15 m a time (the list of stones made afresh every cell's width, both ways) and ${got[mode].slow.toFixed(4)} ms walking 0.051 m a time (made afresh a third as often)`)
  }
} finally { await browser.close(); await server.close() }
