// M1 (for looking, not a check): every recipe drawn by the studio on WebGPU as the gate draws it (900 x 640, still,
// reduced motion, a page screenshot), beside its present WebGL baseline, with the share of pixels that differ by the
// gate's own measure. Writes loop/gpu1/sheet/<id>.png (baseline left, WebGPU right) and sheet.json.
//   node loop/gpu1/sheet.mjs [id,id,...] [--metal]
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), out = join(root, process.env.SHEET_OUT ?? 'loop/gpu1/sheet'), PORT = 5218
mkdirSync(out, { recursive: true })
const metal = process.argv.includes('--metal'), asked = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2].split(',') : null
const ids = asked ?? readdirSync(join(root, 'rocks')).filter((k) => statSync(join(root, 'rocks', k)).isDirectory()).flatMap((k) => readdirSync(join(root, 'rocks', k)).filter((id) => existsSync(join(root, 'rocks', k, id, 'recipe.json'))))
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' })
process.on('exit', () => server.kill())
const base = `http://localhost:${PORT}`
let up = false
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(base)).ok } catch { await new Promise((r) => setTimeout(r, 250)) } }
const args = metal ? ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ args }), results = existsSync(join(out, '../sheet.json')) && asked ? JSON.parse(readFileSync(join(out, '../sheet.json'), 'utf8')) : {}
const queue = [...ids]
async function worker() {
  for (let id = queue.shift(); id; id = queue.shift()) {
    const context = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
    try {
      await page.goto(`${base}/?rock=${id}&shot`)
      await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 240000 })
      const failed = await page.evaluate(() => window.__failed)
      if (failed) throw new Error(failed)
      const shot = PNG.sync.read(await page.screenshot({ type: 'png' })), file = join(root, 'tests/baseline', `${id}.png`)
      const old = existsSync(file) ? PNG.sync.read(readFileSync(file)) : null
      const share = old && old.width === shot.width && old.height === shot.height ? pixelmatch(old.data, shot.data, null, shot.width, shot.height, { threshold: 0.12 }) / (shot.width * shot.height) : null
      const both = new PNG({ width: shot.width * 2, height: shot.height })
      if (old) PNG.bitblt(old, both, 0, 0, old.width, old.height, 0, 0)
      PNG.bitblt(shot, both, 0, 0, shot.width, shot.height, shot.width, 0)
      writeFileSync(join(out, `${id}.png`), PNG.sync.write(both))
      results[id] = { differ: share, errors: [...new Set(errors)].slice(0, 3) }
      console.log(id, share === null ? 'no baseline' : `${(100 * share).toFixed(2)}%`, errors.length ? `errors: ${[...new Set(errors)].slice(0, 2).join(' | ')}` : '')
    } catch (e) { results[id] = { failed: String(e).slice(0, 300), errors }; console.log(id, 'FAILED', String(e).slice(0, 300)) }
    await context.close()
  }
}
await Promise.all(Array.from({ length: 4 }, worker))
writeFileSync(join(out, '../sheet.json'), JSON.stringify(results, null, 1))
const shares = Object.values(results).map((r) => r.differ).filter((v) => typeof v === 'number').sort((a, b) => a - b)
console.log(`${shares.length} compared; median ${(100 * shares[shares.length >> 1]).toFixed(2)}%, most ${(100 * shares[shares.length - 1]).toFixed(2)}%, within 1.5%: ${shares.filter((v) => v <= 0.015).length}; failed ${Object.values(results).filter((r) => r.failed).length}`)
await browser.close()
process.exit(0)
