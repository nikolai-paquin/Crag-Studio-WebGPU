// M0 trial P1 (throwaway): does Playwright's Chromium give WebGPU headless on this machine?
// Tries each installed build and flag set; prints adapter facts. No network: a blank page.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
// localhost is a secure context, which WebGPU needs; about:blank is not.
const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>p1</title>') }).listen(0)
const url = `http://localhost:${server.address().port}/`
const tries = [
  ['headless shell, plain', {}],
  ['headless shell, unsafe-webgpu', { args: ['--enable-unsafe-webgpu'] }],
  ['headless shell, unsafe-webgpu + metal', { args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }],
  ['full chromium new headless, plain', { channel: 'chromium' }],
  ['full chromium new headless, unsafe-webgpu', { channel: 'chromium', args: ['--enable-unsafe-webgpu'] }],
  ['full chromium, swiftshader adapter', { channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] }],
]
for (const [name, opt] of tries) {
  let browser
  try {
    browser = await chromium.launch(opt)
    const page = await browser.newPage()
    await page.goto(url)
    const facts = await page.evaluate(async () => {
      if (!('gpu' in navigator)) return 'navigator.gpu missing'
      const a = await navigator.gpu.requestAdapter()
      if (!a) return 'no adapter'
      const i = a.info ?? {}
      const d = await a.requestDevice()
      return `${i.vendor} / ${i.architecture} / ${i.device} / ${i.description}; fallback=${a.isFallbackAdapter ?? i.isFallbackAdapter}; maxTex=${d.limits.maxTextureDimension2D}; features=${[...a.features].filter(f => /texture-compression|timestamp|float32-filterable|indirect/.test(f)).join(',')}`
    })
    console.log(`${name}: ${facts}  [${browser.version()}]`)
  } catch (e) { console.log(`${name}: FAILED ${String(e).split('\n')[0]}`) }
  await browser?.close()
}
server.close()
