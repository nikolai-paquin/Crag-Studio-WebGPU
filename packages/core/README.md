# @crag/core

The rock generator of Crag: a small recipe in; closed typed-array meshes at four levels of detail, each with baked maps, out. Pure TypeScript with no dependencies, no three.js and no DOM, so it runs in Node, in a browser and in a worker. The same recipe and seed give the same bytes everywhere.

```ts
import { build, validate } from '@crag/core';

const recipe = { version: 1, id: 'block', name: 'Block', kind: 'boulder', seed: 7,
  fabric: { beds: 0.3, jointA: 0.5, jointB: 0.6 }, break: { loss: 0.5 }, weather: { round: 0.6 } };

const problems = validate(recipe);            // [] when the recipe is sound
const rock = build(recipe);                   // full: four levels with maps, a few seconds
const quick = build(recipe, { quality: 'preview' });   // one mesh with vertex colours, under 300 ms

for (const piece of rock.pieces) for (const level of piece.levels) {
  // level.positions, level.indices, level.uvs ... typed arrays; level.maps holds the baked pictures
}
```

Also here: `stand`, `standLine`, `standMask` and `standCave` (where pieces go on a land), `collide` and `hull` (a piece's collision shape), `buildGround` (a tiling square of stone ground), and `closed`, `flatShare` and `silhouette` (the checks the project's gate uses).

Every piece is a closed solid at every level. Kinds: `boulder`, `cliff`, `outcrop`, `cave`, `dripstone`, `landform`, `masonry`. The recipe format and the rest are in [`docs/RECIPE.md`](https://github.com/nikolai-paquin/Crag-Studio-WebGPU/blob/main/docs/RECIPE.md) and [`docs/EXPORT.md`](https://github.com/nikolai-paquin/Crag-Studio/blob/main/docs/EXPORT.md).

To draw the rock use `@crag/three`; to write a GLB use `@crag/export`.

MIT.
