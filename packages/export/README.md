# @crag/export

GLB export for Crag rock, and the `crag` command. No three.js, no DOM; its PNG and JPEG encoders are its own, so the same rock always gives the same bytes.

```ts
import { build } from '@crag/core';
import { exportGLB } from '@crag/export';

const { glb } = await exportGLB(build(recipe), recipe);   // a Uint8Array
```

The file is glTF 2.0 binary, metres, y up, the ground line at y = 0, with the four levels listed by `MSFT_lod` and base colour, normal, and occlusion / roughness / metalness pictures. `{ most: bytes }` writes the pictures at a lower quality until the file fits.

```bash
npx crag export recipe.json -o out/
```

```bash
npx crag ground ground.json -o out/
```

```bash
npx crag check recipe.json
```

`export` writes one GLB a piece (and `kit.json` for a kit); `ground` writes a tiling stone ground's maps; `check` builds a recipe and reports it against the budgets.

More in [`docs/EXPORT.md`](https://github.com/nikolai-paquin/Crag-Studio-WebGPU/blob/main/docs/EXPORT.md). MIT.
