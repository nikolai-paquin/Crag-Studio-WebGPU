# Review note: your six answers of 1 December 2026, built

Branch `loop/gpu1`, local, nothing pushed. Commits 6d29e1f (denser models, compact GLB, relief and grain) and 739805d (lighting effects).

## What you decided and what was done

1. **All the lighting effects: built, each a switch on the stage** (`effects: { bounce, smooth, reflections }`, `stage.setEffects()`). On in the live studio (off with `effects=off` in the address), off for still pictures so the gate's baselines do not depend on them. With all off the stage draws exactly as before.
   - Anti-aliasing over time: edges and wet glints smoother; close up on wet rock the sparkle is dimmed and the picture a little softer. Costs less than without (it replaces the multisampling). A still picture draws 32 frames to settle.
   - Bounce light: no visible change on a lone boulder; recesses of the canyon wall slightly lighter; under water the sand bed lights the rock's lower faces. About 0.4 to 1.0 ms a frame at 900 x 640.
   - Wet reflections: nothing on dry rock or a wet rounded boulder; on a wet canyon wall, faces beside protruding blocks pick up a faint reflection. About 0.4 to 1.2 ms.
   - **Bounce from the floor: added at your word (1 December).** While bounce is on, the stage has a real lit floor (a dark warm grey, `FLOOR` in `stage.ts`, throwing back about a tenth of its light) that takes the rig's light and the rock's shadow. Only the bounce sees it: on the canvas the floor is still the page behind, the pool of light and the shadow. Under water the sand bed is the floor, as before. What the pictures show: a lone boulder, which bounce did not change at all before, now changes a little, mostly on its lower faces (a pixel changes by 0.09 of 255 on average and 17 or 18 at most, in studio and daylight); the canyon wall changes more than it did (0.38 on average, 46 at most, against 0.07 and 67). The change is slight because the floor is dark; a paler `FLOOR` would throw more. Seen from above with the ground cut off, the buried part of a rock counts as floor to the bounce.
   - To fit the floor's picture beside the others inside the graphics card's limit of 32 bytes a pixel, what the effects read is now packed into three extra pictures instead of four.
   - Two parts reach into three.js internals it does not promise to keep (keeping the canvas see-through under anti-aliasing; settling a still picture in one call). Both are guarded. With the loose three.js range (answer 4) a newer three.js could break them.
   - Not measured: frame cost at pixel ratio 2; whether the moving caustic net smears under anti-aliasing.
   - Pictures (left off, right on): `node loop/gpu2/effects.mjs` writes `loop/gpu2/effects/`.
2. **Relief and grain close to the eye: built** (`packages/three/src/detail.ts`, `packages/core/src/grain.ts`), on the two fullest levels of built and loaded rock, coming in only where a pixel is about as small as a texel of the maps. `CLAUDE.md`'s rule is reworded with your date. Clear ice has neither.
   - What the pictures show: grain puts fine texture where the maps had run out into blur (a pebble at 5 times, a cliff face at 8 times); relief shifts the edges of cracks a little with the eye. Relief's change is small.
   - **The height picture's meaning changed** so that relief had anything to read: it now holds the signed square root of the height (most of a level lies within millimetres of its surface, and a straight scale to the one farthest place left the cracks a single step). `docs/EXPORT.md` says how to read it. A reader of the old meaning would get the wrong heights.
   - One grain picture is shared by every rock (not one per rock family).
   - Pictures: `node loop/gpu2/close.mjs` writes `loop/gpu2/close/` (add `relief` or `grain` for one alone).
3. **Twice the triangles at level 0, every size class** (2,400 / 8,000 / 16,000 / 24,000), in the generator, the gate, `CLAUDE.md` and `PLAN.md`. **No file budget was raised**: the GLB now writes vertices as whole numbers (`KHR_mesh_quantization`), half the bytes, and files came out the size they were:

   | Piece | Before | Twice the triangles, floats | Twice the triangles, whole numbers | Budget |
   |---|---|---|---|---|
   | pebble (stone) | not measured | 0.21 MB | 0.17 MB | 0.4 MB |
   | amphibolite (boulder) | 1.11 MB | 1.30 MB | 1.10 MB | 1.2 MB |
   | canyon-kit wall-a (cliff) | 2.67 MB | 3.16 MB | 2.70 MB | 3.5 MB |

   Build times did not move (2.9 s and 12 s). `exportGLB(..., { floats: true })` still writes floats; `loadRock` reads both. Maps were left as they are. The `crag` command has no switch for floats yet.
4. **three.js range left loose** (0.187.0 up to below 0.200.0): nothing changed.
5. **Terrain next**: not started from here; it is work in Terrain's own repo. `docs/TERRAIN-ASK-WEBGPU.md` says what Crag needs.
6. **Generator stays on the processor**: nothing changed.

## The gate's pictures

All 255 recipes drawn with the new models, as the gate draws them, against the present baselines: **all within 1.5%** (median 0.15%, most 1.15%, clear ice). `loop/gpu2/sheet/<id>.png` has each pair, baseline left. So **no baseline picture is replaced**. The fingerprints are renewed, since every mesh changed as you asked (`npm run gate -- --update --no-shots` renews fingerprints without touching the pictures).

## The gate's result
