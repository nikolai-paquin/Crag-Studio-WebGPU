// A quick look ahead of the gate, not a check in its place: every piece built on the machine's cores, with the
// gate's own measures of its levels (closed, outline, box, volume, charts) and its file size, so that a fault shows
// in minutes and not after the gate's hours on one thread. It also renews tests/fingerprints.json when given
// `--prints` (as loop/gpu2/prints.mjs does). After `npm run build`.   node loop/gpu2/precheck.mjs [threads] [--prints]
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const core = await import(join(root, 'packages/core/dist/index.js')), exporter = await import(join(root, 'packages/export/dist/index.js'))
const OUTLINE = [1, 0.97, 0.94, 0.88]
if (!isMainThread) {
  parentPort.on('message', async ({ file, piece, label }) => {
    const input = JSON.parse(readFileSync(file, 'utf8')), t = performance.now(), rock = core.build(input, { piece }), ms = performance.now() - t, L = rock.pieces[0].levels, bad = []
    const span = (l) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < l.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], l.positions[i]); hi[i % 3] = Math.max(hi[i % 3], l.positions[i]) } return { lo, hi } }
    const b0 = span(L[0]), d = Math.hypot(...b0.hi.map((v, a) => v - b0.lo[a])), v0 = core.closed(L[0]).volume
    L.forEach((l, i) => {
      const c = core.closed(l), b = span(l), moved = Math.max(...b.lo.map((v, a) => Math.abs(v - b0.lo[a])), ...b.hi.map((v, a) => Math.abs(v - b0.hi[a]))) / d
      if (c.openEdges || c.sharedEdges || c.zeroTriangles || c.pinched) bad.push(`level ${i} not watertight (${c.openEdges} open, ${c.sharedEdges} shared, ${c.zeroTriangles} without area, ${c.pinched} pinched)`)
      if (!(c.volume > 0)) bad.push(`level ${i} inside out`)
      if (l.triangles > core.BUDGET[rock.size].triangles[i]) bad.push(`level ${i} triangles ${l.triangles}`)
      const outline = core.silhouette(L[0], l); if (outline < OUTLINE[i]) bad.push(`level ${i} outline ${outline.toFixed(3)} under ${OUTLINE[i]}`)
      if (i && Math.abs(c.volume - v0) / v0 >= 0.05) bad.push(`level ${i} volume ${(100 * Math.abs(c.volume - v0) / v0).toFixed(1)}%`)
      if (moved > 0.02) bad.push(`level ${i} box ${(100 * moved).toFixed(2)}%`)
      if (l.maps.overlap >= 0.005) bad.push(`level ${i} charts overlap ${(100 * l.maps.overlap).toFixed(2)}%`)
    })
    const bury = core.normalise(input).form.bury; if (!(rock.pieces[0].bounds.min[1] <= -bury + 1e-6)) bad.push('does not reach below its ground line')
    const glb = (await exporter.exportGLB(rock, input)).glb.length, low = (await exporter.exportGLB(rock, input, { levels: [3] })).glb.length
    if (glb > exporter.GLB_BUDGET[rock.size]) bad.push(`GLB ${(glb / 1024).toFixed(1)} KB of ${(exporter.GLB_BUDGET[rock.size] / 1024).toFixed(1)} KB`)
    if (low > 60 * 1024) bad.push(`lowest level alone ${(low / 1024).toFixed(1)} KB`)
    parentPort.postMessage({ label, print: core.fingerprint(rock), bad, glb, size: rock.size, ms })
  })
} else {
  const jobs = []
  for (const kind of readdirSync(join(root, 'rocks')).filter((k) => statSync(join(root, 'rocks', k)).isDirectory())) for (const id of readdirSync(join(root, 'rocks', kind))) {
    const file = join(root, 'rocks', kind, id, 'recipe.json')
    if (!existsSync(file)) continue
    const names = core.kitOf(core.normalise(JSON.parse(readFileSync(file, 'utf8')))).map((k) => k.name)
    for (const piece of names) jobs.push({ file, piece, label: names.length > 1 ? `${id}/${piece}` : id })
  }
  const path = join(root, 'tests/fingerprints.json'), prints = JSON.parse(readFileSync(path, 'utf8')), threads = Number(process.argv[2] ?? 12) || 12
  let next = 0, done = 0, changed = 0, faults = 0
  const most = {}
  await new Promise((finish) => {
    for (let i = 0; i < threads; i++) {
      const w = new Worker(fileURLToPath(import.meta.url)), give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate() }
      w.on('message', ({ label, print, bad, glb, size, ms }) => {
        if (prints[label] !== print) changed++; prints[label] = print
        for (const b of bad) { faults++; console.log(`FAULT ${label}: ${b}`) }
        if (!most[size] || glb > most[size].glb) most[size] = { glb, label }
        if (++done === jobs.length) finish(); give()
      })
      w.on('error', (e) => { console.log('FAILED', String(e)); process.exit(1) })
      give()
    }
  })
  if (process.argv.includes('--prints')) writeFileSync(path, `${JSON.stringify(prints, null, 2)}\n`)
  console.log(`${jobs.length} pieces; ${faults} faults; ${changed} fingerprints differ from those recorded${process.argv.includes('--prints') ? ' (now written)' : ''}`)
  for (const [size, m] of Object.entries(most)) console.log(`largest ${size}: ${m.label} ${(m.glb / 1024).toFixed(1)} KB of ${(exporter.GLB_BUDGET[size] / 1024).toFixed(1)} KB`)
}
