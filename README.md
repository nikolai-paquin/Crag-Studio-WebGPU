# Crag

An open-source WebGPU generator for rock: boulders, cliff faces, outcrops, cave walls, dripstone, landforms, worked stone and stone ground, built from a small recipe. Every mesh and texture is made in code; nothing is scanned. It sits beside three tools by the same author: Natural Textures (materials), Foliage (plants) and Terrain (land). Terrain says where rock goes; Crag makes the rock that goes there.

**Live demo: <https://nikolai-paquin.github.io/Crag-Studio-WebGPU/>** (the studio, every rock built in your browser; it needs a browser with WebGPU: a current Chrome, Edge or Safari, or Firefox on Windows or an Apple-silicon Mac. A browser without it is told so and shown the list of recipes). This repository is the WebGPU version; the earlier WebGL version stays at <https://github.com/nikolai-paquin/Crag-Studio>.

**State: 0.1.0; the three.js adapter is 0.2.0, which draws with WebGPU only** (three's `WebGPURenderer`; there is no WebGL fall-back). A recipe of at most 2 KB goes the whole way: a rock mass cut by beds and joints, broken and weathered, a closed mesh at four levels of detail, baked maps, a GLB. The repository holds 255 recipes in seven kinds and 29 stone grounds, and every one passes the gate. The packages have not been published to npm yet.

## What it makes

| Kind | What | Recipes |
|---|---|---|
| `boulder` | Stones, boulders and blocks from 5 cm to 12 m, in the rock types of `docs/RECIPE.md`; sets and heaps of stones | 126 |
| `cliff` | Wall pieces and kits (walls, a cap, a nose, a corner; rows stacked in tiers) that stand along a face | 8 |
| `outcrop` | Ledges, knobs and tors | 3 |
| `cave` | Rock round a passage, as a kit of ten parts with ports | 4 |
| `dripstone` | Stalactites, stalagmites, curtains | 2 |
| `landform` | Rock that starts from a shape: arches, stacks, hoodoos, reef, pillow lava, sea rocks | 97 |
| `masonry` | Worked stone in courses: walls, ruins, cairns, a wall on a crag | 15 |

`grounds/<id>/ground.json` holds the stone grounds (gravel, shingle, scree, sea floor): a tiling square baked from a recipe's stones, drawn so it never repeats.

Every piece is a closed solid at every level, built the same to the byte in Node and in every browser, and held to fixed budgets for triangles, map size, file size and build time (`CLAUDE.md`).

## Use it

```ts
import { build } from '@crag/core';
import { createRock } from '@crag/three';

scene.add(createRock(build(recipe)));
```

A full build takes seconds, so a game builds once, exports, and loads the file:

```ts
import { loadRock, standMany } from '@crag/three';

const rock = await loadRock(await (await fetch('/rock/basalt-kit-wall-a.glb')).arrayBuffer());
const many = standMany(rock, places);   // places: { x, y, z, turn, scale }[]
scene.add(many.group);                  // then many.update(camera) once a frame
```

`docs/EXPORT.md` covers the GLB, kits, collision, standing along a line or from a mask, grounds, water and wet rock. `docs/RECIPE.md` is the recipe format.

| | |
|---|---|
| `packages/core` | `@crag/core`: recipe in, closed meshes with levels of detail and baked maps out. Pure TypeScript, no three.js, no DOM. |
| `packages/three` | `@crag/three`: built rock as three.js meshes, standing, the foot blend, grounds, caustics, and the stage. three.js is a peer dependency, used through its WebGPU renderer (`three/webgpu`). |
| `packages/export` | `@crag/export`: GLB with levels of detail, PNG and JPEG encoders, and the `crag` command. |
| `apps/studio` | The editor and test bench. |
| `rocks/<kind>/<id>/recipe.json` | One folder per rock. |

## Work on it

```bash
npm install
```

```bash
npm run dev
```

The studio opens at http://localhost:5211.

```bash
npm run gate
```

runs every check; a change is done only when it prints `GATE PASSED`.

```bash
npm run build
```

```bash
npm run crag -- export rocks/boulder/block/recipe.json -o out/
```

writes `out/block.glb`.

## Not checked yet

- The exported GLB has been read back by the project's own tests and loader, and its pictures opened in Chromium. It has not been opened in Blender, Godot, Unity or Unreal.
- Pieces have been judged alone, in kits and on the studio's test slope, not yet on Terrain's land.
- The limits that are known and left are listed in `docs/ROCK-LIST.md` and `loop/BOARD.md`.

MIT. The methods and their papers are cited above the code that implements them and listed in `PLAN.md`, section 3.
