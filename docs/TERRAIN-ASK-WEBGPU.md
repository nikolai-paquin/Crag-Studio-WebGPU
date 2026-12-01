# Ask for Terrain: a WebGPU stage, so Crag's pieces can stand on the canyon again

Written 2026-12-01, when Crag's adapter moved to WebGPU (three's `WebGPURenderer` and node materials only; the owner's decision that everything draws with WebGPU). Terrain is not changed from here: this is what Crag needs from it.

## What stopped working

Crag's canyon bench (`apps/bench`, the canyon page) stood Crag's pieces in Terrain's scene, drawn by Terrain's own `WebGLRenderer`, with Terrain's land shadow spliced into Crag's materials as GLSL (`shade.install(material, 'sunShade(vCragAt)')`). Crag's materials are now node materials. three's `WebGLRenderer` does not draw them, and GLSL text cannot be spliced into them. The canyon page is parked (it says so; `&anyway` runs it as it is).

## What Crag needs

1. **Terrain's stage on `WebGPURenderer`**, giving out its renderer, scene and camera as now, so Crag's pieces are added to the one scene and drawn by the one renderer.
2. **The land's shadow as a node**, in place of the GLSL splice: a function that takes a place on the land (the two numbers `vCragAt` held: x and z over the land's extent, plus a half) and gives the sun's share there, as a three shading-language node. Crag lays it on each piece with `lay(material, 'terrain-shade', { colour: (rgb) => rgb.mul(shade(at)) })` (`@crag/three`, `layers.ts`), or however Terrain would rather have it multiply the direct light.
3. **The same three.js**: Crag is tested on 0.187.0, imported from `three/webgpu` and `three/tsl`.

## What Crag does on its side when that exists

The canyon page's `dress` becomes the `lay()` call above, its `createStage` awaits Terrain's, and the page is un-parked. The foot blend (`createFoot`) and standing (`standRock`, `standMany`) need nothing from Terrain: they already draw on WebGPU.
