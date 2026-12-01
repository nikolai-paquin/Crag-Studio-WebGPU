// M6 (measurements for the owner's numbers; nothing here changes a budget): what a denser top level or a larger map
// would cost, by setting the budget table in this script's own memory and building. Plain builds on one thread;
// the file is a GLB with JPEG pictures as the command writes it, not fitted to any size.
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), core = await import('@crag/core'), exporter = await import('@crag/export')
const cases = [['cliff/canyon-kit', 'wall-a', 'cliff'], ['landform/swim-through', undefined, 'block'], ['boulder/amphibolite', undefined, 'boulder']]
const was = JSON.parse(JSON.stringify(core.BUDGET))
for (const [path, piece, size] of cases) {
  const recipe = JSON.parse(readFileSync(join(root, 'rocks', path, 'recipe.json'), 'utf8')), t = was[size].triangles, m = was[size].map
  const options = [['as now', t, m], ['level 0 doubled', [t[0] * 2, t[1], t[2], t[3]], m], ['levels 0 and 1 doubled', [t[0] * 2, t[1] * 2, t[2], t[3]], m], ['level 0 four times', [t[0] * 4, t[1] * 2, t[2], t[3]], m], ['maps twice the side', t, m * 2], ['level 0 doubled, maps twice the side', [t[0] * 2, t[1], t[2], t[3]], m * 2]]
  console.log(`\n${path}${piece ? ` ${piece}` : ''} (${size})`)
  for (const [name, tris, map] of options) {
    core.BUDGET[size].triangles = tris; core.BUDGET[size].map = map
    try {
      const t0 = performance.now(), rock = core.build(recipe, { piece }), ms = performance.now() - t0, levels = rock.pieces[0].levels
      const glb = (await exporter.exportGLB(rock, recipe, {})).glb.length, b = rock.pieces[0].bounds, across = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
      console.log(`  ${name}: triangles ${levels.map((l) => l.triangles).join(' / ')}; maps ${levels.map((l) => l.maps.size).join(' / ')}; all levels closed ${levels.every((l) => core.closed(l).ok)}; built in ${(ms / 1000).toFixed(1)} s on one thread (bake ${(rock.facts.steps.bake / 1000).toFixed(1)} s); GLB ${(glb / 1048576).toFixed(2)} MB; dense mesh ${rock.facts.dense} triangles; ${across.toFixed(1)} m across`)
    } catch (e) { console.log(`  ${name}: FAILED ${String(e).slice(0, 160)}`) }
    core.BUDGET[size].triangles = was[size].triangles; core.BUDGET[size].map = was[size].map
  }
}
