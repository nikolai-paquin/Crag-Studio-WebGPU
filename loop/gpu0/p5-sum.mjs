// M0 trial P5 (throwaway): sums up p5-*.jsonl.
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = dirname(fileURLToPath(import.meta.url))
const rows = readdirSync(dir).filter((f) => /^p5-\d+\.jsonl$/.test(f)).flatMap((f) => readFileSync(join(dir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)))
const bad = rows.filter((r) => r.error); const ok = rows.filter((r) => !r.error)
console.log(`${rows.length} pieces, ${bad.length} failed`, bad.slice(0, 3))
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1], max = (a) => Math.max(...a)
for (const size of ['stone', 'boulder', 'block', 'cliff']) {
  const s = ok.filter((r) => r.size === size); if (!s.length) continue
  const share = (k) => Math.round(100 * s.reduce((t, r) => t + (r.steps[k] ?? 0), 0) / s.reduce((t, r) => t + r.ms, 0))
  const worst = s.reduce((a, b) => (b.ms > a.ms ? b : a)), dense = s.reduce((a, b) => (b.dense > a.dense ? b : a))
  console.log(`${size}: ${s.length} pieces; build median ${med(s.map((r) => r.ms))} ms, longest ${worst.ms} ms (${worst.id}/${worst.piece}); share of time: contour ${share('contour')}%, simplify ${share('simplify')}%, unwrap ${share('unwrap')}%, bake ${share('bake')}%; dense mesh median ${med(s.map((r) => r.dense))} triangles, most ${dense.dense} (${dense.id}); level 0 median ${med(s.map((r) => r.tris[0]))}; map ${s[0].map}`)
}
