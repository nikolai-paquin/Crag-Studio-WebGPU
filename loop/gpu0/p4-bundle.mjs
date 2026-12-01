// M0 trial P4 (throwaway): how large the node versions are beside the GLSL ones, minified and gzipped as the
// adapter's own build does it (three and core left out). Nothing is written to disk.
import { build } from 'vite'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
import { root } from './serve.mjs'
const tmp = resolve(root, 'loop/gpu0/.entries'); mkdirSync(tmp, { recursive: true })
const entries = {
  'ground material, GLSL (now)': `export { createGroundMaterial } from '${resolve(root, 'packages/three/src/ground.ts')}'`,
  'ground material, nodes': `export { createGroundMaterialGPU } from '${resolve(root, 'loop/gpu0/web/ground-gpu.ts')}'`,
  'stage, WebGL (now)': `export { createStage } from '${resolve(root, 'packages/three/src/stage.ts')}'`,
  'stage, WebGPU': `export { createStage } from '${resolve(root, 'loop/gpu0/web/stage-gpu.ts')}'`,
}
let i = 0
for (const [name, code] of Object.entries(entries)) {
  const file = resolve(tmp, `e${i++}.ts`); writeFileSync(file, code)
  const out = await build({ configFile: false, logLevel: 'silent', resolve: { alias: { '@crag/core': resolve(root, 'packages/core/src/index.ts') } },
    build: { write: false, target: 'es2022', minify: true, lib: { entry: file, formats: ['es'] }, rollupOptions: { external: [/^three($|\/)/, '@crag/core'] } } })
  const text = (Array.isArray(out) ? out[0] : out).output[0].code
  console.log(`${name}: ${text.length} B minified, ${gzipSync(text).length} B gzipped`)
}
