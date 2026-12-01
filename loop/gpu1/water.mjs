import { chromium } from 'playwright'
import { serve, GPU } from '../gpu0/serve.mjs'
const server = await serve(5293), browser = await chromium.launch(GPU), page = await browser.newPage()
page.on('pageerror', (e) => console.log(String(e)))
await page.goto(`${server.url}/water.html`); await page.waitForFunction(() => window.__answer, null, { timeout: 30000 })
console.log(JSON.stringify(await page.evaluate(() => window.__answer)))
await browser.close(); await server.close()
