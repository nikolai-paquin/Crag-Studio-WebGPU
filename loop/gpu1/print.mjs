// M6-B (a check by hand): the studio's worker, its bake shared among workers of its own, builds the bytes recorded
// in tests/fingerprints.json; prints its build time.  node loop/gpu1/print.mjs id,id
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), PORT = 5220, base = `http://localhost:${PORT}`
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break } catch { await new Promise((r) => setTimeout(r, 250)) } }
const prints = JSON.parse(readFileSync(join(root, 'tests/fingerprints.json'), 'utf8')), browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
for (const id of process.argv[2].split(',')) {
  const page = await browser.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  await page.goto(`${base}/?rock=${id}&shot`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 240000 })
  const s = await page.evaluate(() => window.cragStudio.stats()), want = prints[id] ?? Object.entries(prints).find(([k]) => k.startsWith(`${id}/`))?.[1]
  console.log(id, s.fingerprint === want ? 'the recorded bytes' : `DIFFERENT BYTES: ${s.fingerprint}, recorded ${want}`, `built in ${Math.round(s.buildMs)} ms`, errors.join(' | '))
  await page.close()
}
await browser.close(); process.exit(0)
