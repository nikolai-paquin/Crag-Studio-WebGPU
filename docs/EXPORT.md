# Export

```bash
npm run build
```

```bash
npm run crag -- export rocks/boulder/block/recipe.json -o out/
```

writes `out/block.glb`. `--separate` also writes each level alone (`block_LOD0.glb` ...), `--levels 0,2` picks levels, `--png` embeds lossless pictures (several times the size). `npm run crag -- check <recipe.json>` builds and prints the figures without writing a file. From code: `exportGLB(rock, recipe, options)` in `@crag/export`. The studio's Export GLB button downloads the same file.

## What is in the file

glTF 2.0 binary, metres, y up, the ground line at y = 0.

- A root node named after the rock, the recipe in its `extras`.
- One node per piece holding level 0. Its lower levels are nodes listed by the `MSFT_lod` extension, with `MSFT_screencoverage` in the node's extras (0.35, 0.14, 0.05, 0.012). A loader that does not know the extension shows level 0.
- Each level: one mesh with `POSITION`, `NORMAL`, `TANGENT`, `TEXCOORD_0`, and one material with base colour, normal, and occlusion / roughness / metalness in one picture as glTF expects.
- The height picture is in the file too, named in the material's `extras.crag.height` (a texture index), with `extras.crag.heightRange` in metres. Red is height (128 on the level's surface), written as its square root so that millimetres near the surface keep their steps: with `v = red / 127.5 - 1`, the height is `v * |v| * heightRange` metres. Green is the vein mask, blue the foot mask.
- Clear ice (a recipe with `surface.clear` above 0) only: each material also has `KHR_materials_transmission` (the recipe's `clear`), `KHR_materials_ior` (1.31) and `KHR_materials_volume` (one thickness for the piece, half its least breadth, and a blue attenuation colour over 1 m), all listed in `extensionsUsed`, and the root's extras carry `clear`. `loadRock` reads them back as a physical material. A file of any other rock is written exactly as before.
- Pictures are baseline JPEG (quality 84, the normal picture 90) from the project's own encoder, written from the standard; the same rock always gives the same bytes.

Geometry is written as whole numbers (`KHR_mesh_quantization`, listed in `extensionsRequired`), half the bytes of floats: positions as 16-bit steps across the level's box, with one scale and a shift on the level's node that turn them back to metres (a step is a quarter of a millimetre on a 16 m piece); normals 16-bit; tangents 8-bit; texture coordinates 16-bit. three.js, Babylon, Godot, Unity's glTFast and Blender read this extension. `exportGLB(rock, recipe, { floats: true })` writes plain 32-bit floats for a reader that does not. `loadRock` reads both, so files written before 0.2 still load.

## Detail close to the eye

`createRock(rock)` and `loadRock(glb)` give the two fullest levels of each piece two things that come in only where a pixel is about as small as a texel of the maps: relief (the height picture read along the line of sight, so cracks and joints have depth; the outline does not change) and grain (a tiling picture made by `grain()` in `@crag/core`, laid from three sides, finer than the maps). Both are on unless switched off or turned down: `createRock(rock, { detail: false })`, `loadRock(glb, { detail: { relief: 0.5, grain: 1 } })`. Clear ice has neither. A loaded rock keeps those two levels' height pictures for it, which are otherwise not loaded. A game that draws with its own materials can do the same with `closeUp(material, ...)`.

## Not checked yet

The file has been read back by the project's own tests and its pictures opened in Chromium. It has not been opened in Blender, Godot, Unity or Unreal; that is M6.

## A kit

A cliff recipe that gives a kit (`form.variants` above 1) is written as one GLB per piece, named `<id>-<piece>.glb`, and `kit.json`:

```json
{ "generator": "crag", "id": "canyon-kit", "width": 10, "height": 7, "depth": 3, "bury": 2,
  "joins": "...how the pieces stand together, in words...",
  "pieces": [ { "name": "wall-a", "file": "canyon-kit-wall-a.glb", "role": "wall", "at": 0, "min": [..], "max": [..] }, ... ] }
```

`width`, `height`, `depth` and `bury` are the recipe's (pieces are built a little beyond them, and `min` and `max` are each piece's real box). Each piece's `role` is `wall`, `cap`, `nose` or `corner`. Walls stand in a row along x, a width apart, faces along +z; stand every piece of a row at one height and the beds run through. A cap is a wall for the top row of a face, stood lower; a nose ends a row; a corner stands at an outward bend. Give `stand()` each piece's `front`, its `max[2]` (how far its rock reaches in front of its origin), so that it sinks the kit no deeper than it must. `stand()` in `@crag/core` does this on a land (rows along a face from its foot to its rim, caps along the rim, a corner at each outward bend, a nose at each end, fallen stones at the foot; with `vary`, no two pieces stood quite alike).

A cave's `kit.json` lists its ten pieces (`docs/RECIPE.md`) and gives each its `ports`: for every opening, the middle of its floor line (`x`, `y`, `z` in the piece's own space) and `out`, the way it looks over the ground. To join two pieces, put the next piece's origin at a port and turn it so that its own front (which looks along +z) looks back the way the port looks out.

## Shipping built rock in a game

**From the studio:** the top bar's **Export** button builds every piece of the rock shown and downloads the same files the command writes: one GLB a piece, and `kit.json` for a kit. Beside it, **Game ready** shows the lighter rock (below) at a press, and Export then writes that. **From the command:** as below.

**Lighter rock.** The budgets are ceilings, and a build spends them. Where a game wants fewer triangles, ask for a share: the studio's **Game ready** button (50%, or the last share chosen), its **Detail** menu (View group: 100%, 75%, 50%, 35%, 25%, 15%) or the command's `--detail 0.5`. Every level then has about that share of its usual triangles (a basalt wall at 50% is 5,700 / 1,900 / 570 / 118 where it was 11,400 / 3,800 / 1,140 / 236). The maps keep their size, so the file shrinks by less than the triangles do. At the default the rock is byte for byte what it always was. The lowest level is not cut with the others: it is 40 to 250 triangles, and it is the outline seen far off.

A full build takes seconds (a cliff piece or block up to 80 s on one core, now that its maps are 4096 pixels a side), so a game does not build rock when it starts. Nearly all of that is the bake, which the `crag` command and the studio share out among the machine's cores (`--threads n` on the command; 1 for none): the files are the same bytes however many threads make them, and only the wait is shorter. Code of your own does the same with `buildWith()` and `bakeShare()` from `@crag/core`. It is built once, exported, and loaded:

1. **Export once**, on the developer's machine: `npm run build`, then `npm run crag -- export rocks/cliff/basalt-kit/recipe.json -o out/basalt-kit`. That writes one GLB for each piece, with its four levels of detail and their maps, and `kit.json`.
2. **Ship the GLBs** with the game, as any other asset.
3. **Load them** with the adapter, into a scene drawn by three's `WebGPURenderer` (the adapter's materials are node materials; `createRenderer()` from `@crag/three` gives a WebGPU renderer, or null where the browser has none). It reads Crag's own GLB directly and gives back the same levels of detail; it is handed the file's bytes and fetches nothing itself:

```ts
import { loadRock, standMany } from '@crag/three';

const rock = await loadRock(await (await fetch('/rock/basalt-kit-wall-a.glb')).arrayBuffer());
const cliffs = standMany(rock, places);        // places: { x, y, z, turn, scale }[]
scene.add(cliffs.group);
// every frame, before drawing:
cliffs.update(camera);
```

`standMany()` draws all the copies of one level of detail in one draw call, so a hundred copies of a piece cost four calls (and four more in the shadow pass), not a hundred. Each copy's level is chosen every frame by its distance. Where one level hands over to the next a copy is drawn at both, each keeping the pixels the other leaves out, so nothing swaps. A copy out of sight is not drawn, but one nearer than `always` (80 m) is still drawn into the shadow map, so shadows do not come and go as the eye turns. Its options: `until` (where each level hands over, metres), `band` (how wide a hand-over is), `far` (beyond which nothing is drawn), `always`, and `dress` and `foot` as `standRock()` has them.

**Tens of thousands of copies.** Give `standMany()` the renderer, `standMany(rock, places, { compute: renderer })`, and the graphics card chooses each copy's level in a compute pass, where otherwise the page loops over every copy each frame. The picture, the fades and the shadows are the same. Measured on one boulder at 1200 by 600 on an Apple graphics card (`node loop/gpu1/stand.mjs`): at 1,000 copies a frame took 0.51 ms against 0.70 ms; at 10,000, 0.91 ms against 1.92 ms; at 100,000, 1.80 ms against 8.18 ms, the page's own share of that falling from 4.77 ms to 0.17 ms. Under about a thousand copies there is little in it. `drawn()` is then read back from the card now and then, so it is a few frames old.

`standRock()` takes a loaded rock too. It makes one object for every copy, which suits a few pieces looked at closely.

The line bench (`apps/bench/line.html`, measured by `node scripts/line.mjs <folder>`) stands a hundred basalt walls this way from pre-built files and prints what each way of drawing costs.

### Colliding with it

Every piece's GLB carries, in its first node's `extras.crag`, a shape to collide with: `collision.box` (its box) and `collision.hull` (a closed convex mesh of about forty corners round its lowest level: `positions` and `indices`), and `colour`, the piece's average colour. `kit.json` has the same for each piece. `loadRock()` gives them back as `piece.collision` and `piece.colour`; core's `collide(piece)` makes them from a built piece. A hull is one convex body: a cave piece or an arch wants several, and has only its box and the one hull round all of it.

### Standing a kit along a line

For a game with its own land: `standLine(points, side, pieces, { ground, closed, vary, sink })` in `@crag/core` stands a kit's walls along a line of corners (x east, z south), faces to the side named as the line is walked, a nose at each end of an open line and a corner piece at each sharp outward bend. It returns the same list `stand()` does, for `standRock()` or, piece by piece, `standMany()`. `standCave(mouth, pieces)` does the like for a cave from one of Terrain's cave records: mouth, tunnel for as far as it reaches, end.

A tall face: `standLine(..., { tiers })` stacks rows, each higher by three quarters of a piece's height, a third of a depth further back and slid half a step along. With a kit whose recipe has `form.tiers` (docs/RECIPE.md, "A kit"), each row above the first is stood from that row's own pieces (`wall-a@1`, `nose@1`, ...), cut from the rock where that row stands, at the height of the piece below it: the beds, joints and colour bands run on across every row seam. Give each piece's `tier`, `up` and `back` from `kitOf()` in its `StandPiece`, so `standLine` knows which row it is for (`stand()` leaves such pieces out). A kit without them stacks its first-row walls, each row starting one wall further on, so no row is the row below again; its beds do not run on.

### Standing from a mask

For a game with a picture of where a kind of rock goes: `standMask(mask, pieces, { density, seed, vary, turn, steepest, most, line })` in `@crag/core`. `mask` is `{ width, height, share, extent, extentZ?, heights?, normals? }`: `share` holds a number from 0 to 1 for each sample (sample (i, j) at `j * width + i`, i east, j south, the middle of the picture the origin, as a Land), `extent` the metres it covers, and `heights` and `normals` the ground's, if there is ground to stand on. It returns the same list `stand()` does.

- **Loose pieces** (boulders, outcrops, landforms, masonry, the stones of a set) are scattered: about `density` of them on each 100 square metres where the share is 1 (default 1), proportionally fewer where it is less, none where it is 0, each at a seeded place in its own cell of a grid. Each is given a piece by lot and a size within a quarter of the piece's (`vary`, 0 to 1), and the largest are placed first, each kept only where its footprint (the circle round its outline) is clear of all the others and wholly on the mask. A piece is left out where the ground is steeper than `steepest` degrees (default 35) or falls across its footprint by more than its `bury`; it is stood no higher than the ground at its middle and low enough that its buried part reaches the ground under every corner. `turn: 'slope'` faces each down the slope, `'lot'` (the default) turns each by lot. `most` caps the count (default 2000). The same mask, pieces, options and seed give the same list.
- **A cliff kit** (pieces of kind `cliff`) is stood along the mask's edge: the edge where the share is a half is traced into lines, straightened to legs about a wall long and handed to `standLine()` (with `line` for its options, such as `tiers`), the faces looking out of the mask. The mask is the rock and the high ground behind the face (a mesa's top, the land above a scarp); with heights, an edge whose outside is higher than its inside is the back of a face and is left out. Loose pieces given with a kit are kept clear of its walls.

### A column field for far cliffs

`createColumnField(points, side, { depth, front, width, height, ground, colour })` in `@crag/three` is the cheap form of columnar basalt: six-sided prisms in a band behind a line, one draw call, eighteen triangles a column, stepped down toward the front, in a colour given to it (a loaded basalt piece's `colour`, so the two read as one rock from far off). It has no maps and no levels of detail; it is for distance and for the gaps between built pieces, not for standing next to. The line bench shows it (`c`) with the first pieces' hulls (`h`).

### Stone ground: gravel, shingle, riverbeds, scree

A gravel lot or a shingle beach is millions of stones, and none of them can be a mesh. Crag draws them in two layers, both from one recipe's stones so they match:

1. **A baked ground.** `buildGround(recipe, { size, span, least, most, cover, pattern, relief })` in `@crag/core` lays stones on a square (far more small than large, each its own tone, rounded or broken as the recipe is) and bakes it to four maps that repeat without a seam: colour, normal, occlusion with roughness, height. `pattern` presses in a rake's ridges or wheel ruts. The command writes them as pictures with a JSON file: `npm run crag -- ground rocks/boulder/river-cobbles/recipe.json -o out/ground --least 0.05 --most 0.3 --span 4.8`. `createGroundMaterial(ground)` in `@crag/three` makes a lit material of it; give the land texture coordinates of its place in metres over `span`. It carries every stone too small or too far to be worth a mesh. Near the eye it is drawn with depth (parallax, from the height map; `depth`, `depthFar`): a stone hides the gap behind it and the stones shift against one another as the eye moves, though the land is a flat sheet. The bake also swells the ground into heaps and hollows a few stones across (`swell`), and gives each stone a lumpy skin and, if it is a broken one, a crease. The land's own relief (a beach's berms and cusps, a riverbed's bars) is the land's to have: the bench adds some to each scene to show what it does.
2. **Stones round the eye.** `createScatter(stones, { radius, density, most, ground, mask, size })` stands real stones (a set's pieces, say) on that ground, round the camera. How far off a stone is drawn goes by its size (`reach`, metres of distance for each metre of stone, 130 by default, up to `radius`, 160 m): each is let go when it is a few pixels across, so pebbles go a few paces off and boulders at the edge of sight, and over the last third of its distance a stone thins away pixel by pixel where it stands, so nothing is large when it goes and nothing moves as it goes. Where each stands comes from a rule over a grid of cells, not a stored list, so the land may be any size; `most` caps how many are stood, so the cost does not grow with the area. Each kind of stone at each of two levels of detail is one draw call. `mask` says where stones lie and `size` how large they are at a place (larger at the foot of a scree). Call `update(camera)` once a frame.

The studio shows five grounds (its list's **Stone ground** group, or `/ground.html`; keys 1 to 5): a gravel lot, raked gravel, a dry riverbed, a shingle beach and a scree slope, each laid over 800 m of land and walked, with what it costs printed. Each is a file, `grounds/<id>/ground.json`: the recipe its stones are, the rock they are in, how the square is baked (`bake`) and drawn (`material`), which stones are stood on it (`scatter`), and the shape of the land it is shown on. The page has a panel of sliders for the ground on show (its stones' sizes and rock, heaps and hollows, a pattern, how it is drawn, and each kind of stood stone's number, size and distance); a change is applied where the eye stands, and only what changed is made again. **Save** writes the edited ground to its file, `grounds/<id>/ground.json` (through the studio's dev server, so it works when the studio is run with `npm run dev`, not from a built copy); **Reset** puts the file's back; **Copy** gives the ground as JSON. A control that differs from the file carries the studio's faint dot, and its label, double-clicked, puts the file's number back. `node scripts/ground.mjs` takes the page's pictures and numbers. On this machine, 800 m of land: the ground alone is one draw call; with stones, 5 to 22 draw calls and 0.8 to 2.3 ms a frame for up to 9,200 stones stood (0.2 to 0.9 million triangles). The ground does not repeat: the material lays the square in three-cornered patches, each with a throw of its own, and where two patches meet the higher stone wins, so no stretch of ground shows the same stones twice and no join shows as a fade (`patches` sets their size). A pattern's lines run on across the patches (`pitch` in the ground and its JSON file says how far apart they are). Known flaw: the nearest tall broken stones, seen from low down, are a little stretched on their steep sides (`depth` lowers it). Not done: a rake's lines curving round a boulder (the pattern is straight, and repeats with the square); a wet band at a water's edge; stones sorted by size within the baked square. The patches and the depth cost about fifteen more texture reads a pixel everywhere and up to sixty more within `depthFar` of the eye; on this machine that was about a millisecond a frame at 1400 by 800.

The page's **Export maps (.zip)** button (and `window.cragGround.exportZip()`, which gives the bytes without saving) packs the baked ground as one stored zip: `<id>_ground_colour.png`, `_normal.png`, `_orm.png`, `_height.png` and `<id>_ground.json`, the same fields `crag ground` writes. `crag ground grounds/<id>/ground.json` also reads a ground file: it finds the stones' recipe (and the rock's, if the file names one) under `rocks/*/*/recipe.json` (or `--rocks <dir>`), puts the stones in that rock keeping their own sharpness, bakes with the file's `bake` options (flags on the command line win), and names the files by the ground's id.

### Sea-bed ground

`buildGround()` (and `crag ground`) take three more options for a sea floor:

- `pattern: 'ripples'` presses in the even, sharp-crested ripples waves leave in sand; `'current'` the lopsided, bent ripples of a current. `pitch` is a ripple's length and `relief` its height. As with a rake, `Ground.pitch` says how far the pattern repeats along x, and the adapter's material throws its patches by whole ripples.
- `shapes: 'shells'` lays shallow ribbed fans in place of stones (one in three cup upward); `'branches'` lays short knobbed rods, the broken fingers of coral.
- `fines` is how light the fine stuff between the stones is (0.45 by default: dark grit; near 1 for sand, where the sand is most of what shows), and `floor` gives it a colour of its own (`'#rrggbb'`): pale mud under black nodules, sand under shells.

- `bend` (0 to 1, default 0.3) is how far ripples bend as they run; `forks` (0 to 1, default none) lays a second set with one ripple more across the square, showing in patches, so that crests split in two or end where the sets meet.

`createGroundMaterial(ground, { wetBelow, wetBand })` darkens and glosses the ground below a height, drying out over `wetBand` metres above it: the strip of a beach the last wave reached.

### Under water

`createCaustics({ across, wave, strength })` gives a spot light that throws the moving net of bright lines the sun makes under water (`packages/three/src/caustics.ts`): add `light` and `light.target` to the scene and call `update(seconds, x, y, z)` each frame with the place on the ground the light should be over. The pattern is worked out on the graphics card, for each lit pixel, from a handful of sine waves (no picture is made or sent each frame), and stays put on the ground as the light is moved. Whatever the light falls on takes the pattern; no material is changed. The water's haze and colour are the game's own fog.

In the studio the fifth lighting, `underwater` (key 5), shows any rock so; a ground whose file has `deep` (metres of water over it) is shown so on the ground page. This is a view for judging rock by, not a water renderer: there is no surface seen from below, no light shafts and nothing drifting in the water.

### A wet rock and a dry one

`rock.setWet(amount)` on what `createRock()` and `createKit()` return darkens and glosses the built rock at run time (0 dry, 1 soaked), for rain or a wave, without building it twice. It changes the material's colour and roughness only. The recipe's own `surface.wet` is still there for rock that is always wet.

### Keeping a file inside its budget

`exportGLB(rock, recipe, { most })` writes the pictures again at a lower JPEG quality, ten at a time down to 44, until the file is no more than `most` bytes; the result's `quality` says what was used. `GLB_BUDGET` holds the budgets by size class, and `crag export --fit` uses them. A recipe held to the budgets never needs this and its bytes are unchanged by it; a shape put in another rock by `dress()` may, since that rock's surface was not made for the shape's size. The studio's own export fits to the budget this way.
