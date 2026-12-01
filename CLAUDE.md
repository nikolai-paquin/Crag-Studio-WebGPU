# Crag

An open-source WebGPU generator for rock (boulders, cliff faces, outcrops, cave walls, ore veins) built from a small recipe. The full plan is `PLAN.md`; read it only when a task needs the wider picture.

## Layout

- `packages/core` — the generator (`@crag/core`). Pure TypeScript, **no three.js and no DOM**: a recipe goes in; closed typed-array meshes at four levels of detail, each with baked maps, come out. Runs in Node and in a worker. `mass.ts` (the rock cut into blocks, as a field), `columns.ts`, `cave.ts`, `dripstone.ts`, `shape.ts` and `masonry.ts` (bodies of their own: columnar rock, rock round a passage, stone grown by dripping water, landforms that start from a shape, and worked stone in courses), `hull.ts` (a piece's collision shape), `ground.ts` (a tiling square of stone ground baked from a recipe's stones), `contour.ts` (field to closed mesh), `simplify.ts` (levels), `unwrap.ts`, `bake.ts`, `surface.ts`, `check.ts`, `build.ts` (`build()` on one thread; `buildWith()` the same bytes with the bake shared among workers the caller supplies, each doing `bakeShare()`).
- `packages/three` — the three.js adapter (`@crag/three`), drawing with three's `WebGPURenderer` and node materials only (`three/webgpu`, `three/tsl`; no GLSL, no `onBeforeCompile`; `layers.ts` is where a lit material's colour and roughness layers are composed, `renderer.ts` makes the WebGPU-or-null renderer): a built rock as meshes with its maps, pieces stood about a land (`standRock`), the foot blend (`createFoot`), and the stage. three.js is a peer dependency, never bundled.
  `createCaustics` is the light that throws the sun's moving net under water; the stage's fifth lighting, `underwater`, uses it.
  It also loads the exporter's GLB (`loadRock`) and stands many copies with one draw call a level (`standMany`): how a game uses built rock (`docs/EXPORT.md`, "Shipping built rock in a game").
- `packages/export` — GLB writer with levels of detail (`@crag/export`), its own PNG and JPEG encoders, and the `crag` command.
- `apps/studio` — the editor and test bench. Reads the packages from source. Scripts drive it through `window.cragStudio`. Its ground page (`ground.html`, pictures and numbers by `scripts/ground.mjs`) shows the stone grounds: a baked ground that never repeats, with stones stood round the eye.
- `grounds/<id>/ground.json` — one folder for each stone ground (a gravel lot, a beach, a sea floor; one with `deep` is shown under water): which recipe's stones, how the ground is baked and drawn, which stones are stood on it.
- `apps/bench` — the canyon bench (`npm run bench`, port 5214; its canyon page is parked until Terrain's stage draws with WebGPU, see `docs/TERRAIN-ASK-WEBGPU.md`): Terrain's first canyon drawn by Terrain's own renderer, read from its folder, with pieces stood on it by `stand()`. The only place that reads a neighbour; for judging only, never built or depended on. Its line page (`line.html`, measured by `scripts/line.mjs <folder>`) stands a hundred basalt walls from pre-built files in `out/` and prints draw calls and frame time for `standRock` and `standMany`.
- `rocks/<kind>/<id>/recipe.json` — one folder per rock (kinds: `boulder`, `cliff`, `outcrop`, `cave`, `dripstone`, `landform`, `masonry`). Format: `docs/RECIPE.md`. A cliff recipe with `variants` above 1 is a kit (walls and a nose); every piece is held to the budgets by itself.
- `scripts/gate.mjs` — the gate. `scripts/look.mjs <folder> <id,id> [turns] [kit]` — pictures of rocks by themselves (or a kit in a row); `scripts/slope.mjs <folder>` — a kit stood on the studio's test slope (`apps/studio/slope.html`, a made-up bending face with plain ground). Both are for looking at a change, not checks. `scripts/cover.mjs [id,id] [--most <percent>] [--map]` — a number for the same slope: how much of the face shows as bare ground through a kit stood on it (after `npm run build`). With `--most` it fails above that share. The gate runs it for every kit. `loop/` — the agent loop's files.
- Read-only neighbours, never written to: Foliage (`~/Foliage Generator`), Terrain (`~/World Builder | Terrian builder`), Natural Textures (`~/Web Texture Studio Texture.io`).

## Commands

- `npm run dev` — the studio at http://localhost:5211
- `npm run gate` — every check. A change is done only when this prints `GATE PASSED`.
- `npm run gate -- --no-shots` skips the browser checks; `--only a,b` limits the per-recipe work to those ids (the last line then says `partial`); `--update` accepts the present screenshots and fingerprints as baselines, only when the look or the output was meant to change.
- `npm run crag -- export rocks/<kind>/<id>/recipe.json -o out/` — the GLB (after `npm run build`).

## Rules

- **Generated, not scanned.** Every mesh and texture is made in code. No photogrammetry, no downloaded meshes or textures.
- **Deterministic.** The same recipe and seed must give byte-identical meshes and maps, in Node and in every browser: in `core` use `sin`, `cos` and `hyp` from `kit.ts`, never `Math.sin`, `Math.cos`, `Math.tan`, `Math.hypot` or `**`, whose last bit differs between engines. All randomness comes from the seeded generator and the whole-number hashes in `core`; never `Math.random()` or the clock in `core`.
- **No copied code.** Never paste from Shadertoy or any source without a licence that allows MIT reuse. Implement from papers and cite them (author, title, year) in a comment above the code.
- **Nothing is downloaded without the owner's go-ahead**: list each file with its name, source, size and licence first. Reference photographs are CC0 only, live in `reference/` (git-ignored), and need the owner's say to list or fetch.
- **Every piece is a closed solid.** Every level of every piece: each edge shared by exactly two triangles, faces outward, reaching below its ground line. Detail is baked into maps, never worked out per pixel at run time.
- **Budgets** (the gate enforces them; set by the owner on 2026-11-25, PLAN.md section 5): recipe 2 KB; triangles at levels 0 to 3: stone (under 1 m) 1,200 / 400 / 120 / 40, boulder (1 to 4 m) 4,000 / 1,200 / 350 / 80, block or outcrop (4 to 12 m) 8,000 / 2,500 / 700 / 150, cliff or cave piece 12,000 / 4,000 / 1,200 / 250; level 0 maps 512 / 1024 / 2048 / 2048 pixels; GLB with maps 0.4 / 1.2 / 3 / 3.5 MB; full build 6 s (stone, boulder) or 25 s; preview build 300 ms; lowest level alone 60 KB; adapter bundle 120 KB gzipped without three.js; screenshots within 1.5% of baseline; a dripstone cluster or fringe (several growths in one piece) is held to the block's numbers, 150 triangles at its lowest level (set by the owner on 2026-11-28); a kit stood on the test slope shows bare ground over at most 1% of the face above the foot (set by the owner on 2026-11-28). If a number cannot be met, stop and ask.
- **Library guarantees:** honour reduced motion, pause off screen, cap pixel ratio at 2, return null instead of throwing when WebGPU is missing (and never fall back to WebGL: the owner's decision of 2026-12-01, everything draws with WebGPU), make no network calls.
- **No new dependencies** in `packages/*` without writing the reason in `loop/REVIEW.md`.
- **Comments** say what a thing is and why, in plain English. Tests go beside each package in `test/`.
- **Never** push, publish to npm, loosen a budget, or start a scheduled task.
- Work on a local branch (`loop/m<N>`), commit as you go, and stop at each review gate.
- Whether a rock *looks* right is the owner's call. Do not claim it does; say what the screenshot shows.
