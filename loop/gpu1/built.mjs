// M1 (a check by hand): the built studio (as the public demo serves it) draws on WebGPU, and in a browser with no
// WebGPU it shows its notice and throws nothing.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), PORT = 5219, base = `http://localhost:${PORT}`
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(root, 'apps/studio'), stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) break } catch { await new Promise((r) => setTimeout(r, 250)) } }
for (const [name, args] of [['with WebGPU (software)', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader']], ['with WebGPU (this Mac\'s card)', ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']], ['without WebGPU', []]]) {
  const browser = await chromium.launch({ args }), page = await browser.newPage({ viewport: { width: 900, height: 640 } }), errors = [], outside = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()) })
  await page.goto(`${base}/?rock=amphibolite&shot`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 }).catch(() => errors.push('never ready'))
  const facts = await page.evaluate(() => ({ gpu: 'gpu' in navigator, canvas: !!document.querySelector('#stage canvas'), notice: document.querySelector('#stage .none')?.textContent ?? null, stats: window.cragStudio?.stats?.()?.closed ?? null }))
  for (const p of ['ground.html?scene=gravel-lot&shot']) { const page = await browser.newPage({ viewport: { width: 900, height: 640 } }); page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); await page.goto(`${base}/${p}`); await page.waitForFunction(() => window.__ready || window.__failed || document.getElementById('note')?.textContent?.includes('WebGPU'), null, { timeout: 180000 }).catch(() => errors.push('ground page never ready')); facts.ground = await page.evaluate(() => ({ ready: !!window.__ready, note: document.getElementById('note')?.textContent?.slice(0, 70) })) }
  console.log(name, JSON.stringify(facts), 'page errors:', errors, 'requests outside the page:', outside.length)
  await browser.close()
}
process.exit(0)
