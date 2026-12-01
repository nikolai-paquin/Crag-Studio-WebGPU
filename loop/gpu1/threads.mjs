// M6-B (checks by hand, after `npm run build`): a build with its bake on worker threads gives the recorded bytes,
// and how long it takes beside a plain build.   node loop/gpu1/threads.mjs kind/id[:piece],...
import { Worker } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { availableParallelism } from 'node:os'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), core = await import('@crag/core')
const threads = Math.min(8, availableParallelism() - 1), hands = Array.from({ length: threads }, () => ({ worker: new Worker(join(root, 'packages/export/bin/bake-worker.mjs')), busy: false })), waiting = []
const deal = () => { for (const h of hands) { if (h.busy || !waiting.length) continue; const job = waiting.shift(); h.busy = true; h.worker.once('message', (m) => { h.busy = false; m.part ? job.done(m.part) : job.fail(new Error(m.error)); deal() }); h.worker.postMessage({ id: 0, task: job.task }) } }
const run = (tasks) => { const all = Promise.all(tasks.map((task) => new Promise((done, fail) => waiting.push({ task, done, fail })))); deal(); return all }
const prints = JSON.parse(readFileSync(join(root, 'tests/fingerprints.json'), 'utf8'))
for (const what of process.argv[2].split(',')) {
  const [path, piece] = what.split(':'), recipe = JSON.parse(readFileSync(join(root, 'rocks', path, 'recipe.json'), 'utf8')), id = path.split('/')[1]
  const t0 = performance.now(), plain = core.build(recipe, { piece }), t1 = performance.now(), shared = await core.buildWith(recipe, { piece }, run, threads * 2), t2 = performance.now()
  const a = core.fingerprint(plain), b = core.fingerprint(shared), want = prints[piece ? `${id}/${piece}` : id]
  console.log(`${what}: plain ${Math.round(t1 - t0)} ms, on ${threads} threads ${Math.round(t2 - t1)} ms (${((t1 - t0) / (t2 - t1)).toFixed(1)} times quicker); ${a === b ? 'the same bytes' : 'DIFFERENT BYTES'}${want ? (b === want ? ', as recorded' : `, NOT as recorded (${want})`) : ''}`)
}
for (const h of hands) await h.worker.terminate()
