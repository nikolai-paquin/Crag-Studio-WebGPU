# @crag/three

The three.js adapter of Crag: built rock as meshes with its baked maps and levels of detail. three.js is a peer dependency (0.170 to below 0.200) and is never bundled.

```ts
import { build } from '@crag/core';
import { createRock } from '@crag/three';

const rock = createRock(build(recipe));
rock.setLevel('auto');       // choose the level by distance from the camera
scene.add(rock);
```

A game loads rock that was built and exported beforehand (`@crag/export`), and stands many copies with one draw call a level:

```ts
import { loadRock, standMany } from '@crag/three';

const rock = await loadRock(bytes);            // the GLB's bytes; the adapter fetches nothing itself
const many = standMany(rock, places);           // places: { x, y, z, turn, scale }[]
scene.add(many.group);                         // then many.update(camera) once a frame
```

Also here: `standRock` (pieces stood about a land), `createFoot` (the ground faded onto the rock at its foot), `createGroundMaterial` and `createScatter` (stone ground that never repeats), `createColumnField`, `createCaustics` (the sun's moving net under water), `RockObject.setWet`, and `createStage` (a small viewer).

It draws with WebGPU only: use three's `WebGPURenderer` (`import * as THREE from 'three/webgpu'`), since its materials are node materials, which three's `WebGLRenderer` does not draw. `createRenderer()` gives such a renderer, or null where the browser has no WebGPU; it never falls back to WebGL. `createStage` is async (`const stage = await createStage(el)`) and gives null in the same case. A scene that adds its own colour or roughness to a piece lays it on with `lay(material, key, { colour, roughness })`.

The library honours reduced motion, pauses off screen, caps pixel ratio at 2, makes no network calls, and returns null instead of throwing when WebGPU is missing.

More in [`docs/EXPORT.md`](https://github.com/nikolai-paquin/Crag-Studio-WebGPU/blob/main/docs/EXPORT.md). MIT.
