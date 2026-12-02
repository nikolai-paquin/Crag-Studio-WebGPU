# Crag: a rock and cliff maker (plan)

Approved by the owner on 2026-11-25. Changes made while building are listed in `loop/REVIEW.md`, not edited in here.

## Context

Terrain stopped drawing its own cliffs on 2026-11-25 (T-712). Six attempts inside its land renderer (ledges, joints, blocks, scans, panels, facets) failed from walking height, and it now only says *where* rock stands (`cliff.png`, `rock.bin`, `lines.json`). Crag is the fourth tool: it makes the rock that goes there, as closed meshes with levels of detail and baked maps, generated in code from a small recipe.

Decided by you in this session: name **Crag**, scope **`@crag/*`**; folder stays `Stone-Cliff Generator`; first sitting ends at the **M0 gate**; the canyon bench draws the land with **Terrain's own renderer**; the **proposed budget set** (section 5).

What I found in the three repos that changes the brief:

- **Natural Textures has no CPU evaluator.** Every material is GLSL on the GPU, with float hashes that differ between graphics cards, and no seed. Its stone, lichen and moss are solid 3D noise in object space, which suits a closed mesh. Because `core` must be pure TypeScript and byte-identical, Crag cannot call it; it must *match* it (section 3, Surface).
- **Foliage's rock is not simple**: 547 lines, 13 forms, 33 recipes, capped at 6,000 triangles, vertex colours only, and its three stone packs are Poly Haven scans. Recommendation in section 8.
- **Foliage has no `window.*Studio` API and no map baking.** Those come from Terrain (`apps/studio/src/api.ts`) and are written new, respectively.
- **The first-canyon pack on disk is stale** (written before T-712: no `cliff.png`, no `rock.bin`). It must be rebuilt with Terrain's own command, writing into Crag's folder.
- Terrain's pack lacks rock kind, bed direction, face lines and more (section 7).

## 1. Setup (copied from Foliage, as Terrain did)

Stack: npm workspaces, TypeScript strict, Vite, Vitest, Playwright (from the gate only), three.js as a peer dependency, no UI framework. Node 20+.

| Part | What it is |
|---|---|
| `packages/core` (`@crag/core`) | Pure TS, no three.js, no DOM. Recipe in; typed-array meshes (four levels), UVs and baked maps out. Also `stand()`, which reads a Terrain pack and returns where pieces go. |
| `packages/three` (`@crag/three`) | Adapter and stage: piece material (baked maps + tiling grain + foot blend), instancing, level switching. |
| `packages/export` (`@crag/export`) | GLB writer with `MSFT_lod`, PNG and JPEG encoders, CLI `npm run crag`. Node. |
| `apps/studio` | Editor and test bench, with the canyon bench. |
| `rocks/<kind>/<id>/recipe.json` | One folder per rock. Kinds: `boulder`, `cliff`, `outcrop`, `cave`. Veins are a layer on any kind. |

Brought over (same author, MIT; attribution comment on each file):

| Brought over | From |
|---|---|
| `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`, licence, CI workflow, package/tsconfig/vite patterns | Foliage root and packages |
| `random.ts` (sfc32 with `fork(label)`), `kit.ts`, `budget.ts`, `waves()`, the `FieldSpec` schema / `validate` / `normalise` / `labels.ts` machinery, `MeshBuilder` | `Foliage Generator/packages/core/src/` |
| `stage.ts`, `prefs`, `dispose`, `spring`, `ease`, `glsl-minify.mjs` | `Foliage Generator/packages/three/` |
| `glb.ts` (quantisation, meshopt, `MSFT_lod`), `png.ts` | `Foliage Generator/packages/export/src/` |
| Studio: `style.css`, `ui.ts`, `palette.ts`, `shortcuts.ts`, `state.ts`, `inspector.ts`, `share.ts`, `main.ts` shape, `?shot` | `Foliage Generator/apps/studio/src/` |
| `window.*Studio` API shape, walk view (eye 1.7 m, 60°) | `World Builder \| Terrian builder/apps/studio/src/api.ts`, `packages/three/src/stage.ts` |
| `loop/RUN.md`, `BOARD.md`, `ROUTER.md`, `LOG.md`, `REVIEW.md`, `limits.json`, `docs/LOOP.md`, agent files (`plant-engineer` becomes `rock-engineer`), `CLAUDE.md` | Foliage `loop/`, `.claude/agents/` |
| `guard.mjs` + tests (unchanged), `usage-statusline.mjs`, `gate.mjs` (checks rewritten for rock), `review-sheets.mjs`, `fetch-references.mjs`, `reference-sheet.mjs` | Foliage `scripts/` |

Not brought over: Foliage's scanned rock packs and `rock-pack.mjs` (scans), `element` and `r3f` packages (not asked for).

- **Accent**: iron-stain red `#cf7a5c` (Textures amber `#d6a865`, Foliage green `#8fbf6a`, Terrain blue `#8fb3d9`). One token; say if you want another.
- **Ports**: studio 5211, preview and gate 5212, Natural Textures comparison 5213, fps 5215, review sheets 5216.
- **Studio API**: `window.cragStudio` with `select`, `set`, `setView('piece'|'kit'|'canyon')`, `look`, `setLight`, `setLevel`, `build`, `whenBuilt`, `stats`, `screenshot`, `exportGLB`.
- **Git**: `git init`, branch `loop/m0`, commit as I go, never push. No scheduled task.
- **`limits.json`**: Foliage's values (2 runs a day, 1.5M tokens a week, stop at 60% usage) until you give others.

## 2. The recipe

Top level: `version`, `id`, `name`, `kind`, `seed`, then six layers. Only fields that differ from the defaults are stored (2 KB budget). Each layer forks the seed by its own label, so changing one layer does not reshuffle the others.

**Form** (what piece is cut from the rock mass)

| Field | Meaning |
|---|---|
| `piece` | boulder: `stone`, `boulder`, `block`. cliff: a list from `wall`, `corner-out`, `corner-in`, `cap`, `foot`, `end`. outcrop: `ledge`, `knob`, `fin`. cave: `mouth`, `tunnel`, `end`. |
| `width`, `height`, `depth` | Metres. A boulder runs 0.05 to 12 m; a cliff wall 4 to 16 m wide. |
| `variants` | How many different pieces this one recipe gives (stone a, b, c; wall a, b, c, d). |
| `batter` | How far the face leans back from vertical, degrees. |
| `overhang` | How far the upper part may stand out past the foot. |
| `bury` | How deep the back and foot reach into the ground. |

**Fabric** (how this kind of rock is built; a preset per `lithology` sets the defaults)

| Field | Meaning |
|---|---|
| `lithology` | `sandstone`, `granite`, `basalt`, `slate`, `limestone`. |
| `beds`, `bedVary` | Bed thickness in metres, and how unequal the beds are. |
| `dip`, `strike` | Tilt of the beds and the compass line they tilt about. |
| `hardVary` | How much beds differ in hardness (soft beds weather back into recesses). |
| `jointA`, `jointB` | Spacing of the two steep joint sets, metres. |
| `jointAngle` | Angle between the two sets (90 = square blocks). |
| `jointVary` | How irregular the spacing is. |
| `persist` | How far a joint runs before it stops at a bed (0 = brick bond, 1 = straight through). |
| `sheeting` | Granite: joints parallel to the outer surface. |
| `columns`, `columnVary` | Basalt: column width, and how far from regular hexagons. |
| `cleave`, `cleaveDip` | Slate: spacing and tilt of the cleavage. |

**Break** (what has fallen away)

| Field | Meaning |
|---|---|
| `loss` | Share of the outer blocks that have fallen out. |
| `depth` | How many blocks deep the loss may reach. |
| `shift` | How far loose blocks have slid or opened along their joints. |
| `rough` | Roughness of a freshly broken face. |
| `conch` | Shell-shaped (conchoidal) fracture, for fine-grained rock. |
| `undercut` | How much soft beds at the foot are cut back. |

**Weather**

| Field | Meaning |
|---|---|
| `round` | Rounding of edges and corners (corners go first). |
| `open` | Widening of joints into cracks. |
| `recess` | How far soft beds weather back. |
| `solution` | Limestone: runnels, pits and widened joints. |
| `hollows` | Sandstone: honeycomb hollows (tafoni). |
| `spall` | Thin sheets flaked off faces. |
| `talus` | Fallen pieces lying at the foot. |

**Veins**

| Field | Meaning |
|---|---|
| `amount`, `width` | How many veins and how thick. |
| `dip`, `strike`, `wander` | Their direction and how much they waver. |
| `branch` | How much they split and rejoin. |
| `proud` | Stands out (harder than the rock) or sunk (softer), -1 to 1. |
| `ore` | Natural Textures preset id for the second material. |

**Surface**

| Field | Meaning |
|---|---|
| `preset` | Natural Textures preset id (`sandstone`, `granite`, `basalt`, `slate`, `limestone`). |
| `tintVary` | Colour difference from bed to bed and block to block. |
| `fresh` | How much paler freshly broken faces are than weathered ones. |
| `stain`, `varnish` | Streaks running down from ledges and cracks; dark desert varnish on old faces. |
| `lichen`, `moss`, `dust` | Cover of each (lichen by exposure, moss in damp hollows and on tops, dust on ledges). |
| `north` | Which side is shaded, so moss and lichen can be placed by aspect. |

How the five kinds differ (preset defaults, all adjustable):

| Kind | Fabric | Break and weather |
|---|---|---|
| Bedded sandstone | Level beds 0.2 to 2 m, unequal hardness, two wide square joint sets | Ledges and recesses, undercut foot, rounded edges, hollows, varnish streaks |
| Jointed granite | Three sets, 1 to 4 m, plus sheeting | Large blocks, strong rounding to corestones, spalling |
| Columnar basalt | Columns 0.3 to 1 m, cross-joints | Stepped column tops, sharp edges, columns missing from the face |
| Slate | Cleavage 2 to 10 cm, steep, with cross joints | Thin plates and splinters, sharp, saw-edged skyline |
| Limestone | Thick beds, joints widened | Runnels down faces, pits, deep cracks between blocks |

## 3. Methods and their papers

Every method is implemented from the paper, cited (author, title, year) above the code. The order follows how rock really breaks.

1. **The rock mass as one field.** Fabric (beds, joints, columns, veins, colour bands) is a function of position in the *formation's* space, not the piece's. Every piece of a cliff kit is a window cut from the same field, so cracks and bands carry across pieces, and beds stay level across a whole canyon when pieces are stood at matching heights. This answers the patchwork failure (T-710).
   - Joint and bed spacing: Priest and Hudson, "Discontinuity spacings in rock", 1976.
   - Joints cutting a mass into blocks, and which blocks can fall: Goodman and Shi, "Block Theory and Its Application to Rock Engineering", 1985.
   - Rock scenery from joints: Ito, Fujimoto, Muraoka and Chiba, "Modeling rocky scenery taking into account joints", 2003; Paris, Peytavie, Guérin, Dischler and Galin, "Modeling rocky scenery using implicit blocks", 2020.
   - Basalt columns: Goehring, Mahadevan and Morris, "Nonequilibrium scale selection mechanism for columnar jointing", 2009; cells after Worley, "A cellular texture basis function", 1996, evened by Lloyd, "Least squares quantization in PCM", 1982.
2. **Break.** Each block is kept or removed, working inward from the free face (outer, unsupported and soft-bedded blocks go first). Kept blocks are joined to the mass behind them, so the result is one solid with stepped faces and overhangs, never a pile of lumps with a ramp showing behind (T-708). Fresh faces get a low, flat roughness.
3. **Weather.** Operations on the signed distance field: corners round faster than edges, edges faster than faces.
   - Beardall, Farley, Ouderkirk and others, "Goblins by spheroidal weathering", 2007; Jones, Farley, Butler and Beardall, "Directable weathering of concave rock using curvature estimation", 2010.
   - Shapes of worn stones: Firey, "Shapes of worn stones", 1974; Domokos, Jerolmack, Sipos and Török, "How river rocks round", 2014.
   - Stone surface weathering and staining: Dorsey, Edelman, Jensen, Legakis and Pedersen, "Modeling and rendering of weathered stone", 1999.
   - Boulder sizes: Turcotte, "Fractals and fragmentation", 1986 (as Terrain uses).
4. **Mesh.** The field is sampled on a grid and meshed by dual contouring, which keeps sharp edges and flat faces where marching cubes would bevel them: Ju, Losasso, Schaefer and Warren, "Dual contouring of Hermite data", 2002; kept manifold after Schaefer, Ju and Warren, "Manifold dual contouring", 2007. Field evaluation by Hart, "Sphere tracing", 1996.
5. **Levels of detail.** Garland and Heckbert, "Surface simplification using quadric error metrics", 1997, and their 1998 paper on colour and texture so all levels share one set of maps. Collapses that open the mesh or flip a face are refused.
6. **Unwrap.** Charts by face direction, since rock is mostly flat faces: Maillot, Yahia and Verroust, "Interactive texture mapping", 1993. Packed with a gutter.
7. **Bake.** A fine field (about 2 cm for a boulder, 4 cm for a cliff piece, never exported as triangles) is projected onto level 0.
   - Normal and height: Cohen, Olano and Manocha, "Appearance-preserving simplification", 1998; tangents after Mikkelsen, "Simulation of wrinkled surfaces revisited", 2008.
   - Ambient occlusion from the distance field, a few taps along the normal: Zhukov, Iones and Kronin, "An ambient light illumination model", 1998.
8. **Surface.** A CPU stone evaluator in `core`, in solid 3D, driven by the fields of the Natural Textures preset (`grain`, `bands`, `crossBed`, `voids`, `layers`, `cleft`, `wear`) and built from the same papers that repo cites (Perlin, "An image synthesizer", 1985; Worley 1996), with integer hashes so output is byte-identical. Unlike a flat material it knows the geometry: colour bands follow the recipe's beds, stains run down from real ledges, moss sits in real hollows, veins are the vein field. It will match Natural Textures closely, not exactly; a script puts the two side by side for you (it reads the Textures repo and never writes to it).
9. **Near detail.** Baked maps hold what is unique to the piece (cracks, occlusion, staining) at roughly 100 to 200 pixels a metre. Grain finer than that comes from the tiling ground pack Terrain already loads, laid from three sides in the adapter. No per-pixel noise at run time.
10. **Foot.** Every piece is a closed solid reaching below ground and behind the face, so no edge shows (T-710, T-711). A baked foot mask lets the adapter fade the terrain's ground onto the rock near the ground line; `talus` adds fallen pieces.

Maps per piece: colour (sRGB); normal (tangent, +Y up); AO / roughness / metalness packed as glTF expects; height with the vein mask and foot mask in its other channels.

## 4. From recipe to GLB

```
recipe -> fabric field -> break -> weather -> signed distance grid
       -> dual contouring (level 0) -> simplify (levels 1-3, shared UVs)
       -> unwrap -> bake maps -> GLB (one per piece, MSFT_lod) + kit.json
```

- Preview in the studio: coarse grid, no maps, colour on vertices, in a worker. Full build on request and on export, cached by recipe hash.
- A cliff recipe gives a kit: several walls, corners, caps and feet, each its own closed mesh and GLB, plus `kit.json` saying how they join and the vertical step at which beds repeat.
- Textures in the GLB: PNG from the project's own encoder; JPEG from a baseline encoder written from the standard (ITU-T T.81, 1992) to meet the file budgets. No new dependency beyond `meshoptimizer`, which Foliage's writer already uses.

## 5. Budgets (yours; the gate enforces them and nothing loosens them)

| | LOD0 | LOD1 | LOD2 | LOD3 | Maps | GLB | Full build |
|---|---|---|---|---|---|---|---|
| Stone (under 1 m) | 2,400 | 400 | 120 | 40 | 512 | 0.4 MB | 6 s |
| Boulder (1 to 4 m) | 8,000 | 1,200 | 350 | 80 | 1024 | 1.3 MB | 6 s |
| Block or outcrop (4 to 12 m) | 16,000 | 2,500 | 700 | 150 | 4096 | 10.5 MB | 80 s |
| Cliff or cave piece | 24,000 | 4,000 | 1,200 | 250 | 4096 | 10.5 MB | 80 s |

LOD0 was doubled by the owner on 2026-12-01 (it was 1,200 / 4,000 / 8,000 / 12,000). The same day a block's and a cliff's maps went from 2048 to 4096, their files from 3 and 3.5 MB to 9 MB and, on 2026-12-02, to 10.5 MB (a boulder's from 1.2 to 1.3 MB the same day), and their build from 25 s to 80 s on one thread.

Recipe 2 KB. Preview build 300 ms. Lowest level alone 60 KB. Adapter bundle 120 KB gzipped without three.js. Screenshots within 1.5% of baseline. If a number cannot be met I stop and ask.

## 6. The gate's checks for rock

Besides types, tests, build, bundle size, provenance, no outside requests and screenshots:

- **Watertight**: every edge is shared by exactly two triangles, in opposite directions; no open edge, no pinched vertex, no zero-area triangle. Every level, every piece.
- **No flipped faces**: positive enclosed volume, and each face normal agrees with the field's gradient.
- **Levels keep the silhouette**: outlines from 14 fixed directions, drawn on the CPU; overlap with level 0 at least 0.97, 0.94, 0.88 for levels 1 to 3; bounding box within 2%.
- **Deterministic**: built twice, positions, indices, UVs and maps byte-identical; a stored fingerprint per recipe catches drift between runs.
- **Within budget**: recipe size, triangles per level, map size, build time, GLB size.
- **Maps**: charts do not overlap, gutters filled, normals of unit length, no empty texel.
- **Stands on ground**: the piece reaches below its ground line by at least `bury`.
- **Kit joins**: where two pieces of a kit meet, colour and height sampled along the seam agree.
- **Flat faces** (a number for the "slag or coral" failure): share of surface lying in near-flat facets, reported per recipe, with a floor for the angular kinds.
- Recipe at `rocks/<kind>/<id>/recipe.json`, valid, id unique.

## 7. Standing pieces on Terrain's land

`stand(pack, kits)` in `@crag/core` is a pure function from the pack's files to a list of (piece, place, turn, size, level hint).

- **Loose rocks** (`rock.bin`, field 7 = scree, rock, lava, ice, ground): lithology from `world.json`'s rock pack; size class from "across"; variant from the record's index; uniform scale only within about 25% of the piece's built size and squash within 15%, so cracks and texels stay true to scale; turned by field 5; sunk as Terrain's notes say; height taken from `height.png` by interpolation, not field 3.
- **Outcrops** (field 7 = face): an outcrop piece, faced along `normal.png`, beds kept level, sunk into the face.
- **Cliffs**: trace runs of `cliff.png` along the contour; measure each face's foot, top and height from `height.png`; cover it with wall pieces overlapping along the run, stacked in tiers if tall, `corner-out` and `corner-in` at bends over 30 degrees, `cap` on top, `foot` and talus below. Heights snap to the kit's bed step so beds line up along the canyon. Pieces sit back into the slope so their closed backs hide the ramp.
- **Caves and overhangs** (`lines.json` formations): `mouth`, `tunnel` and `end` pieces sized from `across` and `reach`.
- **Far view**: Terrain's broken-rock shading stays; pieces fade in over it by distance.

**Canyon bench**: a studio view that loads `@terrain/core` and `@terrain/three` from Terrain's source folder through a dev-only Vite alias, builds `first-canyon`, stands pieces with `stand()`, and walks at 1.7 m. No package depends on Terrain.

**What Terrain's pack would need to give** (follow-up in the Terrain repo; written up in `docs/TERRAIN-ASKS.md`, not done here):

1. Rock kind as a clean field: lithology and the Natural Textures preset id, in `world.json` (today only a pack name and free text).
2. Beds: band height and offset at top level, and strike and dip (today bands are level and buried in the recipe).
3. Joint directions for the land, so faces across a valley share them.
4. Faces as a list (`faces.json`: foot line, top and foot heights, an id per face), or `cliffsIn` exported.
5. `rock.bin`: interpolated height, ground normal, a seed per record, and which outcrop a broken piece belongs to.
6. Cave profiles, and caves cut into `height.png` or a mask of where the land must be hidden.
7. A wetness and shade picture usable for rock (`wet.png` may already do).
8. Small fixes: `on` lists `cliff` but never uses it; the normal encoding in the docs differs from the code; angle ranges differ between `turn` and `facing`.

## 8. Foliage's rock: recommendation

Do not replace it now. After M3 passes, Crag takes over the landscape forms (boulder, block, slab, outcrop, wall, scree, tower, basalt columns), which need baked maps and more triangles than Foliage's 6,000 cap. Foliage keeps the small dressing forms that live inside plant scenes and carry its moss and ivy (stepping stones, dry-stone wall, cairn, gravel bed, crystals, termite mound). Its three scanned stone packs break this tool's "generated, not scanned" rule and are not brought over. Any change is follow-up work in the Foliage repo.

## 9. Milestones (each ends at a review gate; the loop stops for you)

- **M0 Foundation** (this sitting). Repo, harness, guard, gate, studio shell with the new accent, `window.cragStudio`, and a plain jointed block going the whole way: recipe, field, dual contouring, four levels, unwrap, baked maps, GLB, with the watertight, flipped-face, silhouette, determinism and budget checks running. No claim about looks.
- **M1 One boulder and one cliff piece**, sandstone, end to end, stood in the first canyon and judged by you from walking height. Review sheet with reference photographs beside it.
- **M2 The cliff kit**: walls that join, corners, caps, feet, talus; bands and cracks carrying across pieces; foot blend; face tracing from the pack over a whole canyon wall.
- **M3 Kinds of rock**: granite, basalt, slate, limestone; boulders from pebble to house-sized block.
- **M4 Outcrops and cave walls**, from `rock.bin` and `lines.json`.
- **M5 Ore veins, and weathering** (stain, varnish, lichen, moss) compared side by side with Natural Textures.
- **M6 Hand-over**: CLI, `kit.json`, standing a whole world, a check in a game engine, docs, and the written asks for Terrain and Foliage.

## 10. Downloads this plan needs your go-ahead for

Approving the plan approves only these npm packages, at the versions in Foliage's lockfile (sizes approximate, unpacked):

| Package | Licence | Size |
|---|---|---|
| typescript | Apache-2.0 | ~25 MB |
| vite | MIT | ~35 MB with its dependencies |
| vitest | MIT | ~20 MB with its dependencies |
| playwright | Apache-2.0 | ~10 MB, plus Chromium ~170 MB if not already cached by the other repos |
| three, @types/three, @types/node | MIT | ~40 MB |
| pixelmatch, pngjs | ISC, MIT | under 1 MB |
| meshoptimizer | MIT | ~1 MB |

All from registry.npmjs.org. Reference photographs: none listed or fetched until you say so (needed at M1, CC0 only).

One command runs in another repo's code: Terrain's `npm run terrain -- pack first-canyon --out <Crag folder>/loop/pack/first-canyon` at M1, which writes only into Crag's folder.

## 11. Verification (M0)

- `npm run gate` prints `GATE PASSED`: types, unit tests, build, bundle size, and the rock checks of section 6 on the M0 block.
- `npm run dev` serves the studio on 5211; I open it in the browser pane, change a slider, undo, copy a share link, and take `?shot`.
- `npm run crag -- export rocks/boulder/block/recipe.json -o out/` writes a GLB; a test reads it back and checks four levels and four maps; I report its size and triangle counts against the budgets.
- Built twice in Node and once in the browser worker: same fingerprint.
- I report what the screenshots show, not whether it looks like rock. Then the gate opens and I stop.
