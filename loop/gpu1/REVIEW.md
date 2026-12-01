# WebGPU port: review note for M1, M2, M3 and the first step of M6

Written overnight, 1 to 2 December 2026, on the local branch `loop/gpu1` (nothing pushed). You said to carry on without stopping at the review gates; this is everything those gates would have shown. The gate's result is at the end.

## What is done

| | What | How it was checked |
|---|---|---|
| **M1** | The adapter, the studio's three pages and the bench's line page draw with three's `WebGPURenderer` and node materials only. No GLSL is left; the minifier is deleted. `createStage` is async and gives null without WebGPU; three's own fall-back to WebGL 2 is refused. | All 255 recipes drawn as the gate draws them are within 1.5% of their **present WebGL baselines**: median 0.07%, most 1.13% (clear ice). The foot blend and the fade between levels, laid beside the WebGL adapter, differ by 0.01% and 0.03% of pixels. |
| **M2** | The gate's browser stage draws with WebGPU on the software renderer. Three new checks: the adapter takes three only from its WebGPU build and has no WebGL shader code; each rock was drawn by WebGPU and not WebGL; a browser without WebGPU gets a notice, the list of recipes, and no error. `@crag/three` is 0.2.0. Documents updated; `docs/TERRAIN-ASK-WEBGPU.md` written; the canyon page parked. | Partial gate passed on `block`. Full gate: see the end. |
| **M3** | `standMany(rock, places, { compute: renderer })`: the graphics card chooses each copy's level in a compute pass and counts the copies into an indirect draw. Without the option nothing changes. | Against the page's own choosing the picture is identical (0.00% of pixels differ) at 40, 1,000, 10,000 and 100,000 copies, shadows included. |
| **M6, step B** | A build's bake can be shared among workers to the same bytes: `buildWith()` and `bakeShare()` in core, worker threads in the `crag` command (`--threads`), workers in the studio. `build()` gives what it gave. | New unit test (1, 3, 7 shares, out of order, with lichen). On 8 threads a boulder, a cliff piece, a cave and a block all gave the bytes recorded in `tests/fingerprints.json`. `crag export` of the canyon kit with 1 thread and with 8 wrote 7 identical files. |

Bundle: core 55.2 KB + adapter 13.2 KB gzipped at M2, of 120 KB.

### Numbers

Many copies of one boulder, 1200 x 600, this Mac's graphics card (`node loop/gpu1/stand.mjs`):

| Copies | Page chooses (as before) | Card chooses |
|---|---|---|
| 1,000 | 0.70 ms a frame | 0.51 ms |
| 10,000 | 1.92 ms | 0.91 ms |
| 100,000 | 8.18 ms | 1.80 ms |

Build time, one thread against eight (`node loop/gpu1/threads.mjs`):

| Piece | One thread | Eight | |
|---|---|---|---|
| amphibolite (boulder) | 3.0 s | 1.5 s | 2.0 times |
| canyon-kit wall-a (cliff) | 11.6 s | 3.5 s | 3.3 times |
| great-cavern (cave) | 10.7 s | 3.5 s | 3.1 times |
| swim-through (block) | 16.3 s | 3.6 s | 4.6 times |

The gate still times `build()` on one thread against your budgets; no budget was touched.

## What you should look at (pictures are not committed; the scripts make them again)

- `node loop/gpu1/sheet.mjs` writes `loop/gpu1/sheet/<id>.png` for all 255: baseline left, WebGPU right.
- `node loop/gpu1/views.mjs` writes `loop/gpu1/views/`: the views the baselines do not cover, old WebGL adapter left, port right.
- **Clear ice** differs most (7.4% of the stage in a close view). On WebGL the ice showed pale blue; on WebGPU it is greyer and darker. WebGL drew what lies behind see-through material against white at half strength; WebGPU uses what is really behind it, which on the stage is dark. I did not change this: which is right is yours to say.
- **The whole rock, uncut** (the "whole" view): the part below the floor line is paler on WebGPU (1.8%). The floor's pool of light is mixed in linear light there, where WebGL mixed after converting for the screen. Not changed.
- **Under water**: matched to 0.02% by handing the renderer the water colour that comes out as `#13505e` after tone mapping, and haze 0.12 in place of 0.09. Both are in `stage.ts` with the reason.
- **Sky colour on the ground page and the line page** is a little lighter and greyer: this renderer tone-maps the background, WebGL did not. Not changed.
- `loop/gpu1/m4-occlusion-tried.png`: see below.

## Tried and taken back out

**M4, ambient occlusion on the stage** (three's ground-truth occlusion node, as an option off by default). It ran, but on one rock it showed no change I could see (the rock's occlusion is already baked into its maps), and it made the floor's shadow much fainter, because the extra passes treat the see-through floor differently. Left: with it, right of the pair in the picture. Not kept; nothing of it is in the code.

## Not done, and why

- **M4, the rest** (bounce light, temporal anti-aliasing, reflections for wet rock): each changes the stage's look, which is yours to judge, and the occlusion trial says the floor needs rework first.
- **M5** (relief and fine grain on rock at run time): needs your say on the rule "detail is baked, never worked out per pixel at run time", and a 16-bit height picture in the GLB.
- **M6, steps C and D** (denser levels, larger maps): the numbers are yours. Measured options are below.
- **Caustics on the graphics card** and **the scatter of stones on the card**: small, not started.
- **The canyon bench**: parked until Terrain is on WebGPU.

## Measured options for M6's numbers (`node loop/gpu1/options.mjs`; nothing in the source was changed)

One-thread build times; divide by about 3 to 4.5 with the shared bake. GLB with JPEG pictures, not fitted.

| Piece | Option | Triangles at level 0 / 1 | Maps | Build | GLB |
|---|---|---|---|---|---|
| canyon-kit wall-a (cliff, budget 3.5 MB, 25 s) | as now | 11,400 / 3,800 | 2048 | 11.7 s | 2.67 MB |
| | level 0 doubled | 22,800 / 3,800 | 2048 | 11.8 s | 3.16 MB |
| | level 0 four times | 45,600 / 7,600 | 2048 | 11.8 s | 4.06 MB |
| | maps twice the side | 11,400 / 3,800 | 4096 | 41.6 s | 6.17 MB |
| | both | 22,800 / 3,800 | 4096 | 39.5 s | 6.72 MB |
| swim-through (block, 3 MB, 25 s) | as now | 7,600 / 2,374 | 2048 | 16.2 s | 2.74 MB |
| | level 0 doubled | 15,200 / 2,374 | 2048 | 17.8 s | 3.03 MB |
| | level 0 four times | 30,400 / 4,750 | 2048 | 19.3 s | 3.70 MB |
| | maps twice the side | 7,600 / 2,374 | 4096 | 73.9 s | 6.79 MB |
| amphibolite (boulder, 1.2 MB, 6 s) | as now | 3,800 / 1,140 | 1024 | 2.8 s | 1.11 MB |
| | level 0 doubled | 7,600 / 1,140 | 1024 | 2.7 s | 1.30 MB |
| | level 0 four times | 15,200 / 2,280 | 1024 | 2.8 s | 1.67 MB |
| | maps twice the side | 3,800 / 1,140 | 2048 | 9.9 s | 2.57 MB |

Every level stayed a closed solid in every option. Reading: triangles are cheap in time and modest in file size (a level 0 doubled adds about 0.2 to 0.5 MB); maps are what cost (twice the side is about 3.6 times the build and 2.3 times the file). Whole-number positions in the GLB (planned, not built) would take back much of what the triangles add.

## Decisions I took while you were away (each easy to undo)

1. **Baselines were not replaced.** Every recipe was within 1.5% of its present one, so the gate ran against the WebGL baselines as they are.
2. **The gate draws on software WebGPU**, not the real card, as it drew on software WebGL before: the same picture on any machine.
3. **Only `@crag/three` went to 0.2.0**; core and export did not change in what they give, and stay 0.1.0.
4. **three.js floor raised to 0.187.0** (the only version tested); the ceiling is unchanged at below 0.200.0.
5. **`CLAUDE.md`**: "WebGL" became "WebGPU" in the description and the guarantee, with your decision's date; the layout lines name the new files.
6. **I stopped the first full gate** after 4,607 checks with no failure, because M3 and the shared bake had been committed after it began; one full gate on the final commit says more than two.

## Known faults

- **The stone ground page does not draw on the software WebGPU renderer** (it reports "A valid external Instance reference no longer exists"); it draws on the real card. The gate does not draw that page, so the gate does not see this.
- Draw-call counts are counted differently by this renderer (shadow passes are not in them): the line bench prints 96 and 10 where it printed 114 and 17.
- Not tried: Safari, Firefox, a phone, a lost graphics device.

## Still yours to answer

Whether the generator itself should move to the graphics card (I have kept it on the CPU: same bytes everywhere); the order across Crag, Terrain and Foliage; the three.js ceiling; the rule for M5; M6's numbers; which of M4 you want.

## The gate's result

**Full gate on commit e42f47d, 1 December 2026: `GATE FAILED (1)`.** 21,387 checks passed and one failed (the output is `loop/gpu1/gate-full.txt`).

- **What failed:** one unit test of 339, `packages/core/test/tiers.test.ts`, "builds a raised piece as a closed solid within the cliff budget, the same bytes twice". It did not give a wrong answer; it ran out of time. It builds one cliff piece twice and has 60 seconds to do it; it was cut off at 60.
- **Why, as far as I can tell:** the machine was very busy with other tools' work (load average 48 to 60 on this Mac while I looked). I ran the same test on `main` and on this branch at the same moment: both were cut off at 60 seconds in the same way. So `main` fails it too under that load, and the port is not what slowed it. What I have not shown is the test passing on this branch on a quiet machine.
- **Everything else passed**, including every browser check: all 255 recipes drawn with WebGPU and not WebGL, each screenshot within 1.5% of its present baseline, the browser's worker building the same bytes as Node, the build times and sizes inside the budgets, and the page without WebGPU showing its notice.
- I did not lengthen the test's time limit. The gate is run again, whole, once the machine is quiet; that result is added below.

**Second full gate, on commit 50eb168 (the same code as e42f47d; only this note and the gate's output differ), started 05:55 on 1 December 2026 once the machine's load had fallen below 8: `GATE PASSED`.** 21,388 checks, none failed, the unit test that had run out of time among them. The output is `loop/gpu1/gate-full.txt`.
