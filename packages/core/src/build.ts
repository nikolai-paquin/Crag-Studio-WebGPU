// From a recipe to a rock: the mass, its surface as a closed mesh, four levels of detail, and each level's maps.
//
//   recipe -> mass (blocks kept and lost) -> field -> contour (dense closed mesh)
//          -> simplify to each level's triangle budget -> unwrap -> bake that level's maps
//
// Each level has maps of its own, half the side of the level above (so all four cost about a third more than level
// 0's alone): a level of 80 triangles could not keep its outline if it had to keep level 0's chart seams.
// A preview skips the levels and the maps: one mesh, coloured at its vertices, quick enough to follow a slider.
import { bake, claim, finish, texels, type BakedShare, type BakeOptions, type Claims, type Grain, type Maps } from './bake';
import { contour, type Solid } from './contour';
import { closed } from './check';
import { createColumns } from './columns';
import { createCave, type Port } from './cave';
import { createDripstone } from './dripstone';
import { createCragShade, createMasonry } from './masonry';
import { createShape } from './shape';
import { blockAt, createField, createGrain, createMass, maxRecess, maxRound, reachOf, roughReach, type Field, type HeldField } from './mass';
import { createRandom } from './random';
import { BUDGET, kitOf, mapSize, normalise, sizeClass, type Recipe, type SizeClass } from './recipe';
import { simplify } from './simplify';
import { hyp } from './kit';

/** A level cut from the mesh above it. A level may not move its box from the fullest level's by more than a
 * fiftieth of that box's diagonal (the gate's check). One that would (a spike's tip thrown beyond itself, or worn
 * short, as its triangles ran out) is cut again with its box held: first only kept inside it, then, if that is not
 * enough, with its farthest points fixed (simplify's `hold`). The line is drawn at three quarters of the allowance,
 * to leave room for the level it is cut from having moved a little itself. Every other level is cut as it comes. */
function cut(mesh: Solid, target: number, first: Solid | null): Solid {
  let out = simplify(mesh, target);
  if (!first) return out;
  const span = (m: Solid) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < m.positions.length; i++) { const a = i % 3, v = m.positions[i]; if (v < b[a]) b[a] = v; if (v > b[a + 3]) b[a + 3] = v; } return b; };
  const b0 = span(first), diagonal = hyp(b0[3] - b0[0], b0[4] - b0[1], b0[5] - b0[2]);
  const moved = (m: Solid) => { const b = span(m); let most = 0; for (let a = 0; a < 6; a++) most = Math.max(most, Math.abs(b[a] - b0[a])); return most; };
  for (const hold of [1, 2] as const) { if (moved(out) <= 0.015 * diagonal) break; out = simplify(mesh, target, hold); }
  // (the swelling moves the box outward by as much as it moves the surface: it is given only the room left under the
  // allowance, with a tenth of the allowance kept back)
  return swell(out, volumeOf(first), Math.max(0, Math.min(0.006 * diagonal, 0.018 * diagonal - moved(out))));
}

/** The volume a closed mesh holds, cubic metres. */
function volumeOf(m: Solid): number {
  const P = m.positions, T = m.indices;
  let v = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) + P[a + 1] * (P[b + 2] * P[c] - P[b] * P[c + 2]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}

/** A level given back the volume it lost. Cutting a rounded solid down to a few dozen triangles shrinks it (every
 * chord lies inside the curve it replaces), and a level may not hold less than nineteen twentieths of the fullest
 * level's volume (the gate's check). Where a level is more than four and a half hundredths out, each vertex is moved along
 * its own outward direction (the sum of its triangles' normals, each weighted by area) by the one distance that
 * makes up the difference, the volume over the surface's area, twice over since the first move is only nearly
 * right, and never more than `most` metres in all, so that the level's box hardly moves. */
function swell(m: Solid, want: number, most: number): Solid {
  const had = volumeOf(m);
  if (!(want > 0) || Math.abs(had - want) <= 0.045 * want) return m;
  // (brought to within three and a half hundredths, not all the way: a level of a few dozen triangles swollen to
  // the full volume pokes its corners out past the outline it is also held to)
  const aim = want * (had < want ? 0.965 : 1.035);
  const P = Float64Array.from(m.positions), T = m.indices, n = P.length / 3;
  let gone = 0;
  for (let pass = 0; pass < 2; pass++) {
    const N = new Float64Array(n * 3);
    let area = 0;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      area += hyp(x, y, z) / 2;
      for (const v of [a, b, c]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; }
    }
    if (!(area > 0)) break;
    const d = Math.max(-most - gone, Math.min(most - gone, (aim - volumeOf({ positions: P, indices: T })) / area));
    for (let v = 0; v < n * 3; v += 3) { const l = hyp(N[v], N[v + 1], N[v + 2]); if (l > 1e-300) { P[v] += (N[v] / l) * d; P[v + 1] += (N[v + 1] / l) * d; P[v + 2] += (N[v + 2] / l) * d; } }
    gone += d;
  }
  return { positions: P, indices: T };
}
import { vnoise } from './noise';
import { createLichen } from './lichen';
import { createShade, pebbleAt, toSrgb8, type About } from './surface';
import { unwrap, type Unwrapped } from './unwrap';

export interface Level extends Unwrapped {
  triangles: number;
  /** The level's baked maps (a full build), or a colour for each vertex, three sRGB bytes (a preview). */
  maps?: Maps;
  colours?: Uint8Array;
}

export interface Piece {
  name: string;
  levels: Level[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  /** A cave piece only: its openings (cave.ts), the front one first. */
  ports?: Port[];
}

export interface Rock {
  id: string;
  kind: string;
  size: SizeClass;
  pieces: Piece[];
  /** What was built: blocks of rock in the mass (or columns standing), the unit directions of its flat faces (its three plane families, then the cuts that broke its corners), and milliseconds spent. */
  facts: { blocks: number; planes: number[][]; dense: number; ms: number; steps: Record<string, number> };
  /** Ice: how far the rock lets light through, 0 to 1 (the recipe's `surface.clear`). Absent for rock, which is opaque. */
  clear?: number;
}

export interface BuildOptions {
  /** 'preview': one mesh with vertex colours. 'full' (the default): four levels with maps. */
  quality?: 'preview' | 'full';
  /** Which piece of the recipe's kit to build, by name (see kitOf()); the first if not given. */
  piece?: string;
  /** How much of each level's triangle budget to spend, 0.05 to 1 (default 1): 0.5 gives levels of about half the
   * triangles, all but the lowest, which is kept whole (it is small, and it is the far outline). The maps are baked at the same size whatever this is. For a game that wants lighter rock than the
   * budgets allow; a recipe's bytes at the default are not changed by it. */
  detail?: number;
}

const GRID: Record<SizeClass, number> = { stone: 72, boulder: 96, block: 120, cliff: 150 };
// (the time a build took is reported, never used: it does not touch what is built)
const now = () => (globalThis as { performance?: { now(): number } }).performance?.now() ?? 0;

/** What a build needs of a recipe before any mesh is cut: the body, the field the mesh is cut from, the finer field
 * and the grain and colour the maps are baked from. It is quick, and it is the same whoever makes it: a worker
 * handed a share of a bake (bakeShare()) makes its own from the recipe. */
function prepare(input: Recipe, options: BuildOptions) {
  const r = normalise(input), full = (options.quality ?? 'full') === 'full', detail = Math.min(1, Math.max(0.05, options.detail ?? 1));
  const rng = createRandom(r.seed).fork(r.kind);
  const kit = kitOf(r), which = options.piece === undefined ? kit[0] : kit.find((k) => k.name === options.piece);
  if (!which) throw new Error(`This recipe has no piece called "${options.piece}": it has ${kit.map((k) => k.name).join(', ')}.`);
  // Most rock is a mass of blocks; columnar rock (basalt) has a body of its own. Either way what follows needs the
  // same of it: where it lies, the field the mesh is cut from, the finer field and the grain the maps are baked
  // from, and what the colour needs to know.
  // (one of a set of stones has a seed of its own, made from the recipe's and its place in the set)
  const firstSeed = rng.fork('fabric').next(), fabricSeed = which.set ? (firstSeed ^ Math.imul(which.set, 0x9e3779b1)) >>> 0 : firstSeed, columnar = (r.fabric.columns ?? 0) > 0;
  // (and a cave is a body of its own again: rock round a hollow, seen from within)
  type Face = Parameters<typeof createMass>[2];
  const cave = r.kind === 'cave' ? createCave(r, fabricSeed, which) : null, drip = r.kind === 'dripstone' ? createDripstone(r, fabricSeed, which) : null;
  const land = r.kind === 'landform' ? createShape(r, fabricSeed) : null, works = r.kind === 'masonry' ? createMasonry(r, fabricSeed, which) : null;
  const columns = !cave && !drip && !land && !works && columnar ? createColumns(r, fabricSeed, which as Face) : null, mass = cave || drip || columns || land || works ? null : createMass(r, fabricSeed, which as Face);
  const body = (cave ?? drip ?? land ?? works ?? columns ?? mass)!;
  // (everything below works in the piece's own space, its middle at x = 0: the rock is read at its place along the formation)
  const at = body.shift, size = sizeClass(r), min = [body.bounds.min[0] - at, body.bounds.min[1], body.bounds.min[2]], max = [body.bounds.max[0] - at, body.bounds.max[1], body.bounds.max[2]];
  const moved = (f: HeldField): HeldField => { if (!at) return f; const g = ((x: number, y: number, z: number) => f(x + at, y, z)) as HeldField; g.hold = (x, y, z) => f.hold(x + at, y, z); g.release = () => f.release(); return g; };
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const h = span / (full ? GRID[size] : size === 'cliff' ? 48 : 40);
  const rough = r.break.rough, solution = r.weather.solution ?? 0;
  let coarse: HeldField, fine: HeldField, reach: number, pad: number, about: About, planes: number[][];
  if (land) {
    // (a landform: its beds and joints are its own, and so are any flat sides its shape has)
    reach = land.reach;
    coarse = land.field({ fine: false });
    fine = land.field({ fine: true });
    pad = 2 * h;
    about = { seed: land.seed, bedN: land.bedN, along: land.along, block: land.block };
    planes = [[...land.bedN], [land.along[0], 0, land.along[2]], ...land.sides.map((s) => [...s])];
  } else if (works) {
    reach = works.reach;
    coarse = works.field({ fine: false });
    fine = works.field({ fine: true });
    pad = 2 * h;
    about = { seed: works.seed, bedN: [0, 1, 0], along: [1, 0, 0], block: works.block };
    planes = [[0, 1, 0], [1, 0, 0], [0, 0, 1]];
  } else if (drip) {
    // (dripstone: grown, not broken. Its rings lie level; nothing in it is a plane the rock breaks along.)
    reach = drip.reach;
    coarse = drip.field({ fine: false });
    fine = drip.field({ fine: true });
    pad = 2 * h;
    about = { seed: drip.seed, bedN: [0, 1, 0], along: [1, 0, 0], block: drip.block };
    planes = [[0, 1, 0]];
  } else if (cave) {
    reach = cave.reach;
    coarse = cave.field({ fine: false });
    fine = cave.field({ fine: true });
    pad = 2 * h;
    about = { seed: cave.seed, bedN: [0, 1, 0], along: [0, 0, 1], block: cave.block };
    planes = [[0, 1, 0], [1, 0, 0], [0, 0, 1]];
  } else if (columns) {
    // (the cracks between columns and across them: up to two centimetres, more where water has widened them)
    const gap = r.weather.open * Math.min(0.02, 0.04 * (r.fabric.columns ?? 0.5)) + solution * 0.05;
    reach = Math.min(columns.reach, 0.3);
    coarse = moved(columns.field({ fine: false, rough, gap }));
    fine = moved(columns.field({ fine: true, rough, gap }));
    pad = 2 * h + (rough > 0 ? 0.85 * columns.reach : 0);
    about = { seed: columns.seed, bedN: columns.axis, along: columns.sides[0], block: columns.block };
    planes = [[...columns.axis], ...columns.sides.map((s) => [...s])];
  } else {
    const m = mass!, round = r.weather.round * maxRound(m), spacing = Math.min(m.fam[1].s, m.fam[2].s), recess = r.weather.recess * maxRecess(m);
    // (cracks: hairlines to three centimetres; dissolved rock's steep joints are clefts, up to a tenth of the joint spacing)
    const gap = r.weather.open * Math.min(0.03, 0.012 * spacing), cleft = solution * Math.min(0.3, 0.1 * spacing);
    // The mesh is cut from a field that keeps only what the grid can hold: rounding finer than a cube, and the cracks
    // along the joints, are left to the maps.
    // (corestones: each block a rounded stone of its own, the surface worn unevenly besides; and as the blocks
    // become stones the cracks along their joints go, since a stone has none)
    // (nor does a soft bed stand back by a step all round a stone: the recess goes with the cracks)
    const stones = r.weather.corestone ?? 0, corestone = stones * maxRound(m), crack = gap * (1 - stones), back = recess * (1 - stones);
    reach = Math.min(reachOf(m), 0.3);
    coarse = moved(createField(m, { round: round >= 0.75 * h ? round : 0, gap: crack >= 2.5 * h ? crack : 0, cleft: crack + cleft >= 2.5 * h ? (crack >= 2.5 * h ? cleft : crack + cleft) : 0, recess: back, rough, corestone, stones }));
    fine = moved(createField(m, { round, gap: crack, cleft, recess: back, rough, reach, runnels: solution * 0.09, corestone, stones }));
    pad = 2 * h + roughReach(m, rough);
    // (a piece for a row above the first is coloured as the formation is where it lies, raised and set back: see
    // `lifted` below. Which block a point is in is then asked in the piece's own place, as the field is.)
    const l = m.lift;
    about = { seed: m.seed, bedN: m.fam[0].n, along: m.fam[1].n, block: l ? (x, y, z, out) => blockAt(m, x - l[0], y - l[1], z - l[2], out) : (x, y, z, out) => blockAt(m, x, y, z, out) };
    planes = [...m.fam.map((f) => [...f.n]), ...m.chips.map((c) => [...c.n])];
  }
  const plainGrain = createGrain(about, r.break.rough * 0.0012, columns || cave || drip || works ? 0 : r.surface.bands * 0.003, r.surface.pits ?? 0);
  // (pebbles stand a little proud of the paste they are set in; ropy lava is ridged in ropes that curve as it flowed)
  const pebbly = r.surface.pebbles ?? 0, ropy = r.surface.ropes ?? 0, knobbly = r.surface.crust ?? 0, cobble = Math.max(0.05, (3 * 2.5 * 2 * span) / (full ? BUDGET[size].map : 2048)), pebbleSeed = (about.seed ^ 0x5be0cd19) | 0, ropeSeed = (about.seed ^ 0x3956c25b) | 0;
  const grainThere: Field = !pebbly && !ropy && !knobbly ? plainGrain : (x, y, z) => {
    let v = plainGrain(x, y, z);
    // (the deep sea's crust is knobbed, as a bunch of grapes is)
    if (knobbly) v += knobbly * 0.3 * cobble * pebbleAt(x, y, z, ropeSeed, 0.8 * cobble);
    if (pebbly) v += pebbly * 0.35 * cobble * pebbleAt(x, y, z, pebbleSeed, cobble);
    if (ropy) { const flow = (x + 0.6 * z) / 0.11 + 4 * vnoise(x * 0.7, y * 0.7, z * 0.7, ropeSeed) + 1.2 * vnoise(x * 2.9, y * 2.9, z * 2.9, ropeSeed), g = 2 * (flow - Math.floor(flow)) - 1; v += ropy * 0.014 * (1 - g * g) * (0.5 + 0.5 * vnoise(x * 0.5, y * 0.5, z * 0.5, pebbleSeed)); }
    return v;
  };
  // (the colour and the grain are read in the formation's space: along it by the piece's place, and for a piece of a
  // row above the first, up and back by its lift too, so its colour bands carry on from the row below)
  const lifted = mass?.lift ?? [0, 0, 0], lx = at + lifted[0], ly = lifted[1], lz = lifted[2], lifts = !!mass?.lift;
  // (lichen's crust stands a hair proud of the rock and its border lines are sunk: in the normal map only. Its
  // colonies are the colour's own, read at the same size and in the same place)
  const shadeGrain = (2.5 * 2 * span) / (full ? BUDGET[size].map : 2048), top = max[1] + ly, lichen = r.surface.lichen ?? 0;
  const lichenCrust = lichen > 0 ? createLichen(lichen, r.surface.lichenSize ?? 0.14, about.seed, Math.max(0.013, shadeGrain), top) : null;
  const grainLit: Grain = lichenCrust ? (x, y, z, ny, open) => grainThere(x, y, z) + lichenCrust.relief(x, y, z, ny, open) : grainThere;
  const grain: Grain = lifts ? (x, y, z, ny, open) => grainLit(x + lx, y + ly, z + lz, ny, open) : at ? (x, y, z, ny, open) => grainLit(x + at, y, z, ny, open) : grainLit;
  // (two and a half texels of level 0's maps, taking the piece's skin as about four times its span squared)
  const plainShade = createShade(r, about, shadeGrain, top), shadeThere = works?.crag ? createCragShade(r, works.crag, plainShade, shadeGrain, top) : plainShade, shade: typeof shadeThere = lifts ? (x, y, z, nx, ny, nz, out, open) => shadeThere(x + lx, y + ly, z + lz, nx, ny, nz, out, open) : at ? (x, y, z, nx, ny, nz, out, open) => shadeThere(x + at, y, z, nx, ny, nz, out, open) : shadeThere;
  return { r, full, detail, kit, which, cave, body, size, min, max, span, h, coarse, fine, reach, pad, planes, grain, shade };
}

/** What a level's bake is told, beyond its mesh: the same for build() and for a worker doing a share of it. */
const bakeOptions = (p: ReturnType<typeof prepare>, l: number): BakeOptions => {
  const side = mapSize(p.size, l);
  return { size: side, gutter: side >= 512 ? 2 : 1, fine: p.fine, grain: p.grain, shade: p.shade, search: p.span * [0.04, 0.07, 0.12, 0.22][l], reach: p.reach * 0.9, foot: Math.min(0.5, Math.max(0.05, 0.12 * p.r.form.height)) };
};

/** Builds a recipe's rock. The same recipe always gives the same bytes. */
export function build(input: Recipe, options: BuildOptions = {}): Rock {
  const started = now(), steps: Record<string, number> = {};
  let lap = started;
  const mark = (name: string) => { const t = now(); steps[name] = (steps[name] ?? 0) + t - lap; lap = t; };
  const p = prepare(input, options), { r, full, detail, kit, which, cave, body, size, min, max, h, coarse, shade, pad, planes } = p;
  const dense = contour(coarse, [min[0] - pad, min[1] - pad, min[2] - pad], [max[0] + pad, max[1] + pad, max[2] + pad], h);
  if (!closed({ positions: dense.positions, indices: dense.indices, weld: Uint32Array.from({ length: dense.positions.length / 3 }, (_, i) => i) }).ok) throw new Error('The surface did not close at this setting: change the seed or a spacing a little.');
  mark('contour');
  const levels: Level[] = [];
  const whole = dense, bounds = (s: Solid): Piece['bounds'] => {
    const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < s.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], s.positions[i]); hi[i % 3] = Math.max(hi[i % 3], s.positions[i]); }
    return { min: lo, max: hi };
  };
  if (!full) {
    const u = unwrap(whole, 2048, 1), colours = new Uint8Array(u.positions.length), rgb = new Float64Array(4);
    for (let v = 0; v < colours.length; v += 3) {
      shade(u.positions[v] - u.normals[v] * 0.002, u.positions[v + 1] - u.normals[v + 1] * 0.002, u.positions[v + 2] - u.normals[v + 2] * 0.002, u.normals[v], u.normals[v + 1], u.normals[v + 2], rgb);
      colours[v] = toSrgb8(rgb[0]); colours[v + 1] = toSrgb8(rgb[1]); colours[v + 2] = toSrgb8(rgb[2]);
    }
    levels.push({ ...u, triangles: u.indices.length / 3, colours });
  } else {
    const budget = BUDGET[size];
    let mesh = whole, first = whole;
    for (let l = 0; l < 4; l++) {
      // (never fewer than a dozen triangles, however little detail is asked for: below that a solid cannot close)
      // (the lowest level is not cut with the others: it is a few hundred triangles at most, it is the one whose
      // outline shows against the sky, and at half its count the slate and basalt kits lost a tenth of their box. It
      // is made from the level above, so it never has more triangles than that one.)
      mesh = cut(mesh, Math.max(12, Math.floor(budget.triangles[l] * 0.95 * (l < 3 ? detail : 1))), l ? first : null); if (!l) first = mesh;
      mark('simplify');
      const side = mapSize(size, l), gutter = side >= 512 ? 2 : 1;
      const u = unwrap(mesh, side, gutter);
      mark('unwrap');
      const maps = bake(u, bakeOptions(p, l));
      mark('bake');
      levels.push({ ...u, triangles: u.indices.length / 3, maps });
    }
  }
  return {
    id: r.id, kind: r.kind, size, ...((r.surface.clear ?? 0) > 0 ? { clear: r.surface.clear } : {}),
    pieces: [{ name: kit.length > 1 ? `${r.id}-${which.name}` : r.id, levels, bounds: bounds(whole), ...(cave ? { ports: cave.ports } : {}) }],
    facts: { blocks: body.kept, planes, dense: whole.indices.length / 3, ms: now() - started, steps },
  };
}

/** A short fingerprint of everything a rock holds (FNV-1a over its arrays, two 32-bit halves): equal for equal bytes. */
export function fingerprint(rock: Rock): string {
  let a = 0x811c9dc5, b = 0x9747b28c;
  const eat = (bytes: Uint8Array) => { for (let i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 0x01000193); b = Math.imul(b ^ bytes[i], 0x5bd1e995) ^ (b >>> 15); } };
  const of = (arr: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) => eat(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  for (const p of rock.pieces) for (const l of p.levels) {
    of(l.positions); of(l.normals); of(l.tangents); of(l.uvs); of(l.indices); of(l.weld);
    if (l.colours) of(l.colours);
    if (l.maps) { of(l.maps.colour); of(l.maps.normal); of(l.maps.orm); of(l.maps.height); }
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

// Building with the bake shared out. A full build's time is nearly all bake (four fifths of a boulder's, more of a
// cliff piece's), and each texel of a bake is worked out by itself, so the texels can be dealt out among workers.
// Core has no workers of its own (it is the same code in Node, in a page and in a worker): buildWith() is handed a
// function that gets a list of tasks done, each task a share of one level's texels, and whoever calls it decides
// where they run. A worker does a task with bakeShare(), which makes the fields again from the recipe, since a
// field is code and cannot be sent. The bytes are those build() gives, whatever the shares and wherever they run.

/** A share of one level's bake: the recipe and the options the build was asked with, which level, its unwrapped
 * mesh, and which texels (every `step`-th claimed one, starting with the `from`-th). */
export interface BakeTask { recipe: Recipe; options: BuildOptions; level: number; mesh: Unwrapped; from: number; step: number }

// (a worker is handed many shares of the same piece: what it made for the last one is kept. A task's mesh comes to
// a worker as a copy of its own each time, so the claims are kept by level, not by mesh.)
let lastKey = '', lastPrepared: ReturnType<typeof prepare> | null = null;
const lastClaims = new Map<number, Claims>();

/** Does one task: for a worker. */
export function bakeShare(task: BakeTask): BakedShare {
  const key = JSON.stringify([task.recipe, task.options.piece ?? null, task.options.detail ?? 1]);
  if (key !== lastKey || !lastPrepared) { lastPrepared = prepare(task.recipe, { ...task.options, quality: 'full' }); lastKey = key; lastClaims.clear(); }
  const o = bakeOptions(lastPrepared, task.level);
  let claims = lastClaims.get(task.level);
  if (!claims) { claims = claim(task.mesh, o.size); lastClaims.set(task.level, claims); }
  return texels(task.mesh, o, claims, task.from, task.step);
}

/**
 * Builds a recipe's rock as build() does, to the same bytes, with each level's bake cut into `shares` and handed to
 * `run`, which gives back each task's answer in the order of the tasks (a pool of workers each calling bakeShare(),
 * say). A preview has no bake and is built here.
 */
export async function buildWith(input: Recipe, options: BuildOptions, run: (tasks: BakeTask[]) => Promise<BakedShare[]>, shares: number): Promise<Rock> {
  if ((options.quality ?? 'full') !== 'full') return build(input, options);
  const started = now(), steps: Record<string, number> = {};
  let lap = started;
  const mark = (name: string) => { const t = now(); steps[name] = (steps[name] ?? 0) + t - lap; lap = t; };
  const p = prepare(input, options), { r, detail, kit, which, cave, body, size, min, max, h, coarse, pad, planes } = p;
  const dense = contour(coarse, [min[0] - pad, min[1] - pad, min[2] - pad], [max[0] + pad, max[1] + pad, max[2] + pad], h);
  if (!closed({ positions: dense.positions, indices: dense.indices, weld: Uint32Array.from({ length: dense.positions.length / 3 }, (_, i) => i) }).ok) throw new Error('The surface did not close at this setting: change the seed or a spacing a little.');
  mark('contour');
  // Every level's mesh first (each is cut from the one above; none waits on a bake), then all the bakes at once.
  const budget = BUDGET[size], unwrapped: Unwrapped[] = [], tasks: BakeTask[] = [], cuts: number[] = [];
  let mesh = dense, first = dense;
  for (let l = 0; l < 4; l++) {
    mesh = cut(mesh, Math.max(12, Math.floor(budget.triangles[l] * 0.95 * (l < 3 ? detail : 1))), l ? first : null); if (!l) first = mesh;
    mark('simplify');
    const side = mapSize(size, l), u = unwrap(mesh, side, side >= 512 ? 2 : 1);
    mark('unwrap');
    unwrapped.push(u);
    // (a small map is not worth cutting up)
    const step = side >= 512 ? Math.max(1, Math.floor(shares)) : 1;
    cuts.push(step);
    for (let from = 0; from < step; from++) tasks.push({ recipe: input, options: { piece: options.piece, detail: options.detail }, level: l, mesh: u, from, step });
  }
  const answers = await run(tasks);
  const levels: Level[] = [];
  let next = 0;
  for (let l = 0; l < 4; l++) {
    const o = bakeOptions(p, l), u = unwrapped[l], maps = finish(o.size, o.gutter, claim(u, o.size), answers.slice(next, next + cuts[l]), cuts[l]);
    next += cuts[l];
    levels.push({ ...u, triangles: u.indices.length / 3, maps });
  }
  mark('bake');
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < dense.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], dense.positions[i]); hi[i % 3] = Math.max(hi[i % 3], dense.positions[i]); }
  return {
    id: r.id, kind: r.kind, size, ...((r.surface.clear ?? 0) > 0 ? { clear: r.surface.clear } : {}),
    pieces: [{ name: kit.length > 1 ? `${r.id}-${which.name}` : r.id, levels, bounds: { min: lo, max: hi }, ...(cave ? { ports: cave.ports } : {}) }],
    facts: { blocks: body.kept, planes, dense: dense.indices.length / 3, ms: now() - started, steps },
  };
}
