// M0 trial P5 (throwaway): where a full build's time goes, for every piece of every recipe.
// Reads the per-stage times core already records (facts.steps) and the dense mesh's triangle
// count, which nothing has read until now. Node only. Usage: node p5-times.mjs <shard> <of>
import { readdirSync, readFileSync, existsSync, statSync, appendFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const [shard, of] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? 1)]
const core = await import('@crag/core')
const out = join(root, 'loop/gpu0', `p5-${shard}.jsonl`)
const jobs = []
for (const kind of readdirSync(join(root, 'rocks'))) {
  if (!statSync(join(root, 'rocks', kind)).isDirectory()) continue
  for (const id of readdirSync(join(root, 'rocks', kind))) {
    const file = join(root, 'rocks', kind, id, 'recipe.json')
    if (!existsSync(file)) continue
    const input = JSON.parse(readFileSync(file, 'utf8'))
    for (const k of core.kitOf(core.normalise(input))) jobs.push({ kind, id, piece: k.name, input })
  }
}
for (let i = shard; i < jobs.length; i += of) {
  const { kind, id, piece, input } = jobs[i]
  try {
    const rock = core.build(input, { piece }), levels = rock.pieces[0].levels
    appendFileSync(out, JSON.stringify({ kind, id, piece, size: rock.size, ms: Math.round(rock.facts.ms),
      steps: Object.fromEntries(Object.entries(rock.facts.steps).map(([k, v]) => [k, Math.round(v)])),
      dense: rock.facts.dense, tris: levels.map((l) => l.indices.length / 3), map: core.mapSize?.(rock.size, 0) }) + '\n')
  } catch (e) { appendFileSync(out, JSON.stringify({ kind, id, piece, error: String(e) }) + '\n') }
}
