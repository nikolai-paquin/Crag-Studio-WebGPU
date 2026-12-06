// For looking: the published demo, opened in a browser with WebGPU and in one without. Writes loop/gpu2/pages/live-*.png.
//   node loop/gpu2/live.mjs [address]
import { mkdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), out = join(root, 'loop/gpu2/pages'), base = process.argv[2] ?? 'https://nikolai-paquin.github.io/Crag-Studio-WebGPU/'
mkdirSync(out, { recursive: true })
async function look(label, page, url, wait) {
  const errors = [], bad = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })
  page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) bad.push(`outside: ${r.url()}`) })
  await page.goto(url); const got = await wait(page)
  await page.screenshot({ path: join(out, `live-${label}.png`) })
  console.log(label, JSON.stringify(got), '| errors:', errors.length ? errors : 'none', '| not found or outside:', bad.length ? bad : 'none')
}
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const drew = () => { const c = document.querySelector('canvas'); return { canvas: !!c, webgpu: !!c && !!c.getContext('webgpu'), text: (document.body.innerText.match(/Build [\d.]+ s/) ?? [null])[0] } }
await look('studio', await ctx.newPage(), base, async (p) => { await p.waitForSelector('canvas', { timeout: 90000 }); await p.waitForTimeout(25000); return p.evaluate(drew) })
await look('studio-still', await ctx.newPage(), base + '?rock=amphibolite&shot', async (p) => { await p.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 240000 }); return p.evaluate(() => ({ ready: window.__ready, failed: window.__failed })) })
await look('cliff', await ctx.newPage(), base + '?rock=canyon-wall&shot', async (p) => { const t = Date.now(); await p.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 400000 }); return p.evaluate((t) => ({ ready: window.__ready, failed: window.__failed, seconds: Math.round((Date.now() - t) / 1000) }), t) })
await look('ground', await ctx.newPage(), base + 'ground.html', async (p) => { await p.waitForFunction(() => window.__ready === true || typeof window.__failed === 'string', null, { timeout: 240000 }).catch(() => {}); await p.waitForTimeout(3000); return p.evaluate(() => ({ ready: window.__ready, failed: window.__failed, canvas: !!document.querySelector('canvas') })) })
const plain = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await plain.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }) })
await look('no-webgpu', await plain.newPage(), base, async (p) => { await p.waitForTimeout(6000); return p.evaluate(() => ({ canvas: !!document.querySelector('canvas'), text: document.body.innerText.match(/[^.\n]*WebGPU[^.\n]*\./)?.[0] ?? null })) })
await browser.close()
