// Renews tests/fingerprints.json as `npm run gate -- --update --no-shots` would (the same labels: a recipe's id, or
// id/piece for a kit), but with the builds shared among the machine's cores, so it takes minutes where the gate's
// one-thread pass takes hours. It writes nothing but that file; the gate that follows builds every piece itself
// and checks each fingerprint against it. After `npm run build`.   node loop/gpu2/prints.mjs [threads]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const core = await import(join(root, 'packages/core/dist/index.js'))
if (!isMainThread) {
  parentPort.on('message', ({ file, piece, label }) => {
    const rock = core.build(JSON.parse(readFileSync(file, 'utf8')), { piece })
    parentPort.postMessage({ label, print: core.fingerprint(rock) })
  })
} else {
  const jobs = []
  for (const kind of readdirSync(join(root, 'rocks')).filter((k) => statSync(join(root, 'rocks', k)).isDirectory())) for (const id of readdirSync(join(root, 'rocks', kind))) {
    const file = join(root, 'rocks', kind, id, 'recipe.json')
    if (!existsSync(file)) continue
    const names = core.kitOf(core.normalise(JSON.parse(readFileSync(file, 'utf8')))).map((k) => k.name)
    for (const piece of names) jobs.push({ file, piece, label: names.length > 1 ? `${id}/${piece}` : id })
  }
  const path = join(root, 'tests/fingerprints.json'), prints = JSON.parse(readFileSync(path, 'utf8')), threads = Number(process.argv[2] ?? 12)
  let next = 0, done = 0, changed = 0
  await new Promise((finish) => {
    for (let i = 0; i < threads; i++) {
      const w = new Worker(fileURLToPath(import.meta.url)), give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate() }
      w.on('message', ({ label, print }) => { if (prints[label] !== print) changed++; prints[label] = print; if (++done % 40 === 0) console.log(`${done} of ${jobs.length}`); if (done === jobs.length) finish(); give() })
      w.on('error', (e) => { console.log('FAILED', String(e)); process.exit(1) })
      give()
    }
  })
  writeFileSync(path, `${JSON.stringify(prints, null, 2)}\n`)
  console.log(`${jobs.length} pieces; ${changed} fingerprints changed; ${Object.keys(prints).length} recorded`)
}
