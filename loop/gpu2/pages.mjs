// For looking: the studio as GitHub Pages will serve it. Serves apps/studio/dist under /<name>/ (after
// `CRAG_BASE=/<name>/ npm run build -w apps/studio`), opens the studio and the ground page in a browser with WebGPU,
// and one without, and writes a picture of each to loop/gpu2/pages/.   node loop/gpu2/pages.mjs [name]
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), dist = join(root, 'apps/studio/dist'), name = process.argv[2] ?? 'Crag-Studio-WebGPU', out = join(root, 'loop/gpu2/pages')
mkdirSync(out, { recursive: true })
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), prefix = `/${name}/`
  if (!url.pathname.startsWith(prefix)) { res.writeHead(404); res.end('outside the site'); return }
  let file = join(dist, decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html')
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (!file.startsWith(dist) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file))
}).listen(5341)
const base = `http://localhost:5341/${name}/`
async function look(label, page, url, wait) {
  const errors = [], missing = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`) })
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) missing.push(`outside: ${r.url()}`) })
  await page.goto(url); await wait(page)
  await page.screenshot({ path: join(out, `${label}.png`) })
  console.log(label, 'errors:', errors.length ? errors : 'none', '| not found or outside:', missing.length ? missing : 'none')
}
const gpu = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const ctx = await gpu.newContext({ viewport: { width: 1280, height: 800 } })
// (as a visitor opens it: it turns by itself and never says it is ready, so it is given time and then pictured)
await look('studio', await ctx.newPage(), base, async (p) => { await p.waitForSelector('canvas', { timeout: 60000 }); await p.waitForTimeout(25000); console.log('  studio:', await p.evaluate(() => ({ canvas: !!document.querySelector('canvas'), title: document.title }))) })
// (and held still, as the gate opens it, which does say when the full build is drawn)
await look('studio-still', await ctx.newPage(), base + '?rock=amphibolite&shot', async (p) => { await p.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 240000 }); console.log('  studio, still:', await p.evaluate(() => ({ ready: window.__ready, failed: window.__failed }))) })
await look('ground', await ctx.newPage(), base + 'ground.html', async (p) => { await p.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 240000 }).catch(() => {}); await p.waitForTimeout(3000); console.log('  ground:', await p.evaluate(() => ({ ready: window.__ready, failed: window.__failed, canvas: !!document.querySelector('canvas') }))) })
const plain = await gpu.newContext({ viewport: { width: 1280, height: 800 } }); await plain.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }) })
await look('no-webgpu', await plain.newPage(), base, async (p) => { await p.waitForTimeout(6000); console.log('  without WebGPU:', await p.evaluate(() => ({ canvas: !!document.querySelector('canvas'), text: document.body.innerText.match(/[^.\n]*WebGPU[^.\n]*\./)?.[0] ?? null }))) })
await gpu.close(); server.close()
