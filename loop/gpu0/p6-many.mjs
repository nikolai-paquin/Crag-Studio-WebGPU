// M0 trial P6 (throwaway): frame time for many copies, the page culling (as standMany does) against a compute pass
// with indirect draws; and whether both draw the same copies at the same levels.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { serve, root, GPU } from './serve.mjs'
const sizes = (process.argv.find((a) => a.startsWith('--n='))?.slice(4).split(',').map(Number)) ?? [100, 1000, 10000, 100000]
const server = await serve(), browser = await chromium.launch(GPU)
async function take(way, n) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 700)) })
  await page.goto(`${server.url}/many.html?way=${way}&n=${n}`)
  await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 120000 })
  const failed = await page.evaluate(() => window.__failed)
  if (failed) { await context.close(); return { failed, errors } }
  const counts = await page.evaluate(() => window.trial.counts()), frames = await page.evaluate(() => window.trial.frames()), url = await page.evaluate(() => window.trial.shot())
  writeFileSync(join(root, 'loop/gpu0/shots', `p6-${way}-${n}.png`), Buffer.from(url.split(',')[1], 'base64'))
  await context.close()
  return { counts, frames, errors }
}
for (const n of sizes) {
  const cpu = await take('cpu', n), gpu = await take('gpu', n)
  if (cpu.failed || gpu.failed) { console.log(`${n}: FAILED cpu=${cpu.failed ?? 'ok'}\n gpu=${gpu.failed ?? 'ok'}`, (gpu.errors ?? []).slice(0, 3)); continue }
  const f = (x) => x.toFixed(2)
  console.log(`${n} copies: copies drawn at each level, page ${cpu.counts.join('/')}, compute ${gpu.counts.join('/')}; page culling: ${f(cpu.frames.page)} ms of script, ${f(cpu.frames.whole)} ms a frame, ${cpu.frames.calls} calls, ${cpu.frames.triangles} triangles; compute culling: ${f(gpu.frames.page)} ms of script, ${f(gpu.frames.whole)} ms a frame, ${gpu.frames.calls} calls`)
  if (gpu.errors.length) console.log('   compute console:', [...new Set(gpu.errors)].slice(0, 4))
}
await browser.close(); await server.close()
