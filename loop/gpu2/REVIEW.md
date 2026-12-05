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

## Added at your word later on 1 December

- **Maps of 4096 for every block and cliff** (they were 2048; stones stay 512, boulders 1024), with the budgets you set: file 9 MB, full build 80 s on one thread. You first set 8 MB; basalt-kit corner came to 8.20 MB, and you raised it to 9. Measured, on a very busy machine: canyon-kit wall-a 6.75 MB and 45 s; swim-through 7.49 MB and 67 s; slate-kit corner 7.79 MB and 63 s; basalt-kit corner 8.20 MB and 43 s. The lower levels' maps double with it (2048, 1024), the lowest stays 128. The surface's fine detail is tied to the texel, so it is finer too.
  - A dripstone cluster or fringe is held to the block's numbers, so it has 4096 maps as well.
  - The unit tests' time limits were lengthened four times, and the harness's default to 300 s: they are allowances for the harness, not budgets (the gate checks build time itself).
  - One rock's fullest level now holds about 360 MB of pictures on the graphics card. A kit of several pieces shown together holds that for each piece. Not measured: whether a phone can hold it.
  - **The full gate will take much longer** (most recipes are blocks and cliffs, and each now builds about 3.6 times as long).
- **Caustics on the graphics card**: the net is worked out for each lit pixel by a node on the light; no picture is made or sent each frame. Against the old way, same rock and time: a pixel differs by 0.07 of 255 on average, 9 at most. The page's work each frame fell from 4.15 ms to nothing measurable; a moving frame from about 4.6 ms to 0.3 to 0.5 ms. `createCaustics` is called as before; its `size` option is now ignored and its light has no `map`.
- **The scatter of stones on the graphics card**: `createScatter(stones, { ..., compute: renderer })` has the card choose each stone's level and fade; without `compute` it works as before, and that is still the default (the studio's ground page uses the card only with `&card` in the address). Page against card on four grounds at three places: the same number of stones stood each time (3,051 to 9,246), pictures the same but for a handful of single pixels on the scree (cause not traced). A walking frame fell from 3.9 to 8.0 ms to 1.7 to 5.0 ms. The list of candidate stones is still made on the page each time the eye crosses a cell, since it calls the caller's own functions. With `compute`, the stone and triangle counts arrive a few frames late, and three's draw-call count does not include these draws.
  - Pictures: `node loop/gpu2/caustics.mjs`, `node loop/gpu2/scatter.mjs`.

## The gate's pictures

All 255 recipes drawn with the new models, as the gate draws them, against the present baselines: **all within 1.5%** (median 0.15%, most 1.15%, clear ice). `loop/gpu2/sheet/<id>.png` has each pair, baseline left. After the 4096 maps and the caustics change, four drawn again (basalt-kit 0.37%, swim-through 0.29%, drowned-columns under water 0.25%, amphibolite 0.13%) are still well inside; the other 251 were not drawn again and are left to the gate. So **no baseline picture is replaced**. The fingerprints are renewed, since every mesh changed as you asked (`npm run gate -- --update --no-shots` renews fingerprints without touching the pictures).

## The gate's result

**Full gate on commit 35efab4, the night of 1 to 2 December (7.5 hours): `GATE FAILED (33)`**, 21,355 checks passed. Every build was inside 80 s (the slowest 69 s). What failed, and what was done:

- **Lowest levels out of shape (23 checks)**: volume more than 5% from level 0's on 14 pieces, a triangle without area on 7 cave levels, charts overlapping on 2. Two causes, both from the denser top level, and one of my own making:
  - The simplifier may put a merged point outside the mesh's box (the point of least cost for a spike is beyond its tip), which is what broke the stalactite's box (2.45% of 2%). My first fix, holding the six farthest points on every level, cost small levels their volume and made the slivers. Now a level is cut as it always was, and only one that would break its box is cut again with its box held (`cut()` in `build.ts`, `hold` in `simplify.ts`).
  - Cutting a rounded rock to a few dozen triangles shrinks it; against the more exact level 0 that showed as more than 5% on some rocks whatever the simplifier did (lichen-tor 6.2%, quartzite-crag 5.5%). A level more than 4.5% out is now swollen back to within 3.5%, inside the room left under the box allowance (`swell()` in `build.ts`).
  - The simplifier also refuses a collapse that leaves a sliver of under a hundredth of a square millimetre, which as 32-bit floats can have no area (one was found in limestone-cave/tunnel's level 0).
  - No budget was changed for any of this. Measured after: stalactite box 0.30%, lichen-tor volume 3.7%, every level of all 384 pieces closed.
- **File size (9 checks)**: five boulders over 1.2 MB (the most, greenschist, 1,267.5 KB) and four blocks and cliffs over 9 MB (the most, harbour-wall, 10,020 KB). **You set new budgets on 2 December: boulder 1.3 MB, block and cliff 10.5 MB.**
- **One unit test**: fingerprints recorded inside two tests, updated to the new models' values.

`loop/gpu2/precheck.mjs` builds all 384 pieces on the machine's cores with the gate's own mesh and size measures, in minutes: a look ahead, not the gate. Its last run: no fault but the nine sizes above, which the new budgets cover. It also renews the fingerprints (`--prints`).


**Full gate on commit 3f2afd7, 2 December 09:23 to 17:44: `GATE FAILED (1)`**, 21,387 checks passed. Every mesh, size, fingerprint and browser check passed, with the budgets of 2 December.

- **What failed:** `crag-plinth: full build time`, 82,984 ms of 80,000 (the lesser of its two builds).
- **Why, as far as I can tell: the machine, not the code.** The same piece built in 59,070 ms in the gate the night before. Built twice by itself straight after this gate, on the same code, it took 50,508 ms and 63,387 ms; all but a second of each is the bake, and the simplifier, which is what changed between the two gates, takes 0.2 s. Across all pieces this gate's builds were 9% slower than the night before's (8,649 s against 7,918 s in all), in working hours with other tools' work on the machine.
- The budget was not touched. The gate is run again, whole; its result follows.

**Third full gate, on commit 66a956c (the same code), started 17:47 on 2 December: cut off before its end** when the session it ran in closed. It had passed 16,695 checks with none failed (`loop/gpu2/gate-cut-off.txt`). So the last gate to run to its end is the one above: every check passed but one build time, on a busy machine. **There is no `GATE PASSED` yet on the code as it stands.**

## Onto GitHub (5 December)

At your word this becomes a new repository, `nikolai-paquin/Crag-Studio-WebGPU`; the WebGL version stays at `nikolai-paquin/Crag-Studio` (which this folder pushed to until now: `https://github.com/nikolai-paquin/Crag-Studio.git`). The packages' addresses and the README point at the new one, and the README gives the demo's address, `https://nikolai-paquin.github.io/Crag-Studio-WebGPU/`. The demo was built for that address and opened locally as Pages serves it (`node loop/gpu2/pages.mjs`, after `CRAG_BASE=/Crag-Studio-WebGPU/ npm run build -w apps/studio`): the studio draws, held still it says it is ready, the ground page draws, and a browser without WebGPU gets the notice; nothing is asked for from outside the site.
