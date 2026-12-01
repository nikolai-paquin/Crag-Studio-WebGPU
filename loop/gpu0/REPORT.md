# M0 report — six trials before the WebGPU port

1 December 2026. Throwaway work: everything is in `loop/gpu0/`, nothing in `packages/`, `apps/`, `scripts/` or `tests/` was touched, nothing is committed, the gate was not run. Machine: this Mac (Apple GPU through Metal), Playwright's installed Chromium 156, three 0.187.0. No downloads were needed.

## What was found

| Trial | Question | Answer |
|---|---|---|
| P1 | Does headless Chromium give WebGPU here? | **Yes, with what is installed.** The headless shell gives it with `--enable-unsafe-webgpu`; full Chromium gives it with no flag. A software adapter also works (`--use-webgpu-adapter=swiftshader`), so the gate can stay off the real graphics card as it is today. |
| P1 | Is the same picture drawn twice the same? | **Yes: 0.000% of pixels differed** in every case, on Metal and in software. `toDataURL` straight after a draw works. A shot takes the same time as on WebGL on Metal (about 3.5 s, nearly all of it building the rock); software is about twice as slow. |
| P2 | Can the ground material be written as nodes? | **Yes.** `web/ground-gpu.ts`, 60 lines, all steps kept. Against the present material at the same eye: **0.01–0.06% of pixels differ** on gravel lot (two eyes, 1024 and 2048), raked gravel and tidal shingle. Frame time at 1400×800: 1.3–1.9 ms against 1.4–2.1 ms now. The same stones land in the same places. The WebGPU picture is a little lighter overall and the sky colour is not quite the same (see below). |
| P3 | Does the stage work? | **Yes, with seven small changes** (`web/stage-gpu.ts` is the real file with them applied). Differences from the WebGL picture of the same view: raking 0.40%, ground cut 0.42%, underwater 0.82%, daylight 1.35%, studio 1.68%, clear ice 7.84%. |
| P4 | Does the bundle grow? | **No.** Ground material 1.8 KB gzipped as nodes against 2.7 KB now; stage 5.1 KB both ways. |
| P5 | Where does build time go? | **The bake: 77% (stones), 85% (boulders), 95% (blocks), 88% (cliff pieces).** Contouring is 3–21%, simplifying and unwrapping 1–3% together. Over all 384 pieces. |
| P5 | How dense is the mesh that is thrown away? | Median **142,000 triangles for a cliff piece** (level 0 keeps 11,400), 56,000 for a block (7,600 kept), 8,000 for a boulder (3,800 kept), 3,700 for a stone (1,140 kept). The most is 273,536 (`great-cavern`). |
| P6 | Does compute culling with indirect draws work in three 0.187? | **Yes**, and it draws exactly the same copies at the same levels as the present way at every size tried. Frame time below. |

### P6: many copies of one boulder, 1400×800

| Copies | Page culls (as `standMany` does) | Compute culls |
|---|---|---|
| 100 | 0.49 ms a frame | 0.53 ms |
| 1,000 | 0.63 ms | 0.52 ms |
| 10,000 | 1.53 ms | 0.61 ms |
| 100,000 | 5.12 ms | 1.24 ms |
| 400,000 | 15.82 ms | 2.37 ms |

The page's own work per frame at 400,000 copies falls from 7.4 ms to 0.35 ms. Caveats: one plain material, no shadows, no fade between levels, one graphics card.

## What the pictures show (in `shots/`; left or top is WebGL, right or bottom is WebGPU)

- **`p3-metal-boulder_amphibolite_studio.png`** — the same rock, light and shadow shape. On WebGPU the part of the rock below the floor line is paler, as if the floor's pool of light is laid over it more strongly. Not yet tracked down; three changed how it handles see-through surfaces in r185.
- **`p3-metal-boulder_clear-ice-block_studio.png`** — WebGL shows pale blue ice; WebGPU shows the block greyer and darker. The new renderer works out see-through material differently. This one needs your eye in M1.
- **`p3-metal-boulder_amphibolite_underwater.png`** — the caustic net is thrown and lands in the same places. The water behind is a darker blue on WebGPU and the sand bed is paler and less hazed.
- **`p3-metal-boulder_amphibolite_studio_cut.png`** — the ground cut works (through a `ClippingGroup`; `renderer.clippingPlanes` does not exist on the new renderer).
- **`p2-gravel_lot.png`** and the other `p2-*` — the stones match; the WebGPU ground is slightly lighter and the sky a lighter grey.
- **`p6-gpu-100000.png`** against **`p6-cpu-100000.png`** — the two ways of drawing 100,000 copies.

## What this changes in the plan

1. **The gate needs no download and can keep a software renderer.** I would use software WebGPU for the gate (machine-independent, as today) and Metal for the looking scripts. Your call if you would rather the gate use the real card (about twice as fast per shot).
2. **The port is smaller than I estimated.** The hardest shader went across at the first attempt and matches to a few hundredths of a percent. M1 is mostly careful, not hard.
3. **Three look differences need settling in M1**, none a blocker: the pool of light over the buried part, clear ice, and the underwater colours. I will bring each as a side-by-side.
4. **M3 (many copies) is confirmed worth doing**: from 10,000 copies up it is 2.5 to 6.7 times quicker a frame.
5. **M6: the bake is the build.** Splitting it across the machine's cores is where build time is won, and the dense mesh gives real room for a denser top level: a cliff piece has twelve times more triangles before simplifying than level 0 keeps.

## Not checked

- Nothing was run through the gate; `apps/studio` itself was not ported, only the stage and the ground material in a trial page.
- `foot.ts` and `many.ts` (the fade) were not rewritten; they are simpler than the ground.
- Shadows with many copies, lost-device recovery, phone-sized layout, Safari and Firefox.
- P5's times were taken four builds at once, so they run a little long; the shares are sound, the absolute times are not a budget finding.
- Whether `createStage` returns null with WebGPU switched off (written, not tested).

## Files

`p1-headless.mjs`, `p2-ground.mjs`, `p3-stage.mjs`, `p4-bundle.mjs`, `p5-times.mjs`, `p5-sum.mjs`, `p6-many.mjs`, `serve.mjs`, `web/` (the trial pages), `shots/`, `p5-*.jsonl` (the build measurements). Each script can be run again with `node loop/gpu0/<name>`.
