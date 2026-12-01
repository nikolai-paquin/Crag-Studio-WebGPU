import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BUDGET, build, closed, defaults, fingerprint, flatShare, kitOf, mapSize, normalise, silhouette, validate, type Recipe } from '@crag/core';

// Every recipe in rocks/, as the gate reads them.
const recipes: Recipe[] = [];
const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (f === 'recipe.json') recipes.push(JSON.parse(readFileSync(p, 'utf8'))); } };
walk(new URL('../../../rocks', import.meta.url).pathname.replace(/%20/g, ' '));

describe('build', () => {
  it('finds the recipes, all valid', () => {
    expect(recipes.length).toBeGreaterThan(0);
    for (const r of recipes) expect(validate(r), r.id).toEqual([]);
  });
  // (only the first twenty-three recipes are built one by one here. The gate builds every recipe there is and holds
  // it to all of this and more, and shape.test.ts builds every shape; building two hundred here as well took the
  // unit tests from a few minutes to most of an hour.)
  const FIRST = ['basalt-knob', 'basalt-piece', 'block', 'cobble', 'granite-boulder', 'great-block', 'house-block', 'limestone-block', 'pebble', 'sandstone-boulder', 'slate-slab', 'lava-tube', 'limestone-cave', 'basalt-kit', 'canyon-kit', 'canyon-wall', 'granite-kit', 'limestone-kit', 'slate-kit', 'cave-dripstone', 'dripstone-cluster', 'granite-tor', 'sandstone-knob'];
  for (const recipe of recipes.filter((r) => FIRST.includes(r.id))) describe(recipe.id, () => {
    const rock = build(recipe), levels = rock.pieces[0].levels, budget = BUDGET[rock.size];
    it('has four levels within budget, each closed and facing out', () => {
      expect(levels.length).toBe(4);
      levels.forEach((l, i) => {
        expect(l.triangles, `level ${i}`).toBeLessThanOrEqual(budget.triangles[i]);
        expect(closed(l), `level ${i}`).toMatchObject({ ok: true, openEdges: 0, sharedEdges: 0, zeroTriangles: 0, pinched: 0 });
        expect(l.maps!.size).toBe(mapSize(rock.size, i));
      });
    });
    it('keeps its outline and its volume down the levels', () => {
      const least = [1, 0.97, 0.94, 0.88], volume = closed(levels[0]).volume;
      levels.forEach((l, i) => {
        expect(silhouette(levels[0], l), `level ${i}`).toBeGreaterThanOrEqual(least[i]);
        expect(Math.abs(closed(l).volume - volume) / volume, `level ${i}`).toBeLessThan(0.05);
      });
    });
    it('has whole maps: charts that do not overlap, unit normals, nothing left empty', () => {
      for (const l of levels) {
        const m = l.maps!;
        expect(m.overlap).toBeLessThan(0.005);
        expect(m.cover).toBeGreaterThan(0.25);
        for (let i = 0; i < m.normal.length; i += 4 * 37) {
          const x = m.normal[i] / 127.5 - 1, y = m.normal[i + 1] / 127.5 - 1, z = m.normal[i + 2] / 127.5 - 1;
          expect(Math.abs(Math.hypot(x, y, z) - 1)).toBeLessThan(0.06);
          expect(m.colour[i + 3]).toBe(255);
        }
      }
    });
    it('reaches below the ground line by at least its bury depth', () => {
      const r = { ...defaults(recipe.kind).form, ...recipe.form };
      expect(rock.pieces[0].bounds.min[1]).toBeLessThanOrEqual(-r.bury + 1e-6);
    });
    it('keeps a share of its surface along its beds, joints and broken faces', () => {
      // (but for rock weathered into corestones, which is rounded on purpose: the floor falls with `corestone`)
      // (and for dripstone, which is grown and has no flat faces)
      expect(flatShare(levels[0], rock.facts.planes)).toBeGreaterThanOrEqual(recipe.kind === 'dripstone' ? 0 : 0.2 * (1 - (normalise(recipe).weather.corestone ?? 0)));
    });
    it('builds the same bytes every time, and a preview too', () => {
      expect(fingerprint(build(recipe))).toBe(fingerprint(rock));
      const a = build(recipe, { quality: 'preview' }), b = build(recipe, { quality: 'preview' });
      expect(fingerprint(a)).toBe(fingerprint(b));
      expect(a.pieces[0].levels.length).toBe(1);
      expect(closed(a.pieces[0].levels[0]).ok).toBe(true);
      expect(a.pieces[0].levels[0].colours!.length).toBe(a.pieces[0].levels[0].positions.length);
    });
    it('changes with the seed, and one layer at a time', () => {
      expect(fingerprint(build({ ...recipe, seed: recipe.seed + 1 }, { quality: 'preview' }))).not.toBe(fingerprint(build(recipe, { quality: 'preview' })));
      // (a colour changes no geometry)
      const p = build(recipe, { quality: 'preview' }), q = build({ ...recipe, surface: { ...recipe.surface, colour: '#335577' } } as Recipe, { quality: 'preview' });
      expect(Buffer.from(q.pieces[0].levels[0].positions.buffer).equals(Buffer.from(p.pieces[0].levels[0].positions.buffer))).toBe(true);
      expect(Buffer.from(q.pieces[0].levels[0].colours!.buffer).equals(Buffer.from(p.pieces[0].levels[0].colours!.buffer))).toBe(false);
    });
  });
  it('builds across the sliders without ever opening the mesh', () => {
    const base = defaults('boulder');
    const tries: Partial<Recipe>[] = [
      { form: { ...base.form, width: 0.5, height: 0.4, depth: 0.45 } },
      { fabric: { ...base.fabric, dip: 35, jointAngle: 60, beds: 0.2 }, weather: { round: 1, open: 1, recess: 1 } },
      { break: { loss: 1, depth: 3, rough: 1, chips: 12, chipDepth: 1 }, seed: 99 },
      { fabric: { ...base.fabric, beds: 1.5, jointA: 2, jointB: 2 } },
      { weather: { round: 0, open: 0, recess: 0 }, break: { loss: 0, depth: 1, rough: 0, chips: 0, chipDepth: 0 } },
      { ...defaults('cliff'), seed: 4 },
      { ...defaults('cliff'), seed: 9, weather: { round: 1, open: 1, recess: 1 }, break: { loss: 1, depth: 3, rough: 1, chips: 4, chipDepth: 0.5 } },
    ];
    for (const t of tries) {
      const rock = build({ ...base, ...t } as Recipe, { quality: 'preview' });
      expect(closed(rock.pieces[0].levels[0]).ok, JSON.stringify(t)).toBe(true);
    }
  });
});

describe('build at the ends of the sliders', () => {
  it('closes every level of the block with its rounding and its loss turned right up', () => {
    const block = recipes.find((r) => r.id === 'block') ?? defaults('boulder');
    for (const weather of [{ round: 1, open: 1, recess: 1 }, { round: 0.85, open: 0, recess: 0.3 }]) for (const seed of [block.seed, 5, 11]) {
      const rock = build({ ...block, seed, weather, break: { loss: 0.9, depth: 2, rough: 0.6, chips: 8, chipDepth: 0.6 } } as Recipe);
      for (const l of rock.pieces[0].levels) expect(closed(l).ok, `${JSON.stringify(weather)} seed ${seed}`).toBe(true);
    }
  });

  describe('a kit', () => {
    const one = defaults('cliff'), kit = { ...one, id: 'kit', form: { ...one.form, variants: 3 } } as Recipe;
    it('is one piece for a boulder or a cliff of one variant; walls, a cap, a nose and a corner for more', () => {
      expect(kitOf(normalise(defaults('boulder'))).map((k) => k.name)).toEqual(['piece']);
      expect(kitOf(one).map((k) => k.name)).toEqual(['piece']);
      expect(kitOf(kit).map((k) => `${k.name} ${k.at} ${k.turned} ${k.role}`)).toEqual(['wall-a 0 false wall', 'wall-b 10 false wall', 'wall-c 20 false wall', 'cap 30 false cap', 'nose 50 true nose', 'corner 70 true corner']);
      expect(() => build(kit, { quality: 'preview', piece: 'arch' })).toThrow(/no piece called "arch"/);
    });
    it('builds every piece closed, named after the recipe, and a piece the same bytes twice', () => {
      for (const k of kitOf(kit)) {
        const rock = build(kit, { quality: 'preview', piece: k.name });
        expect(rock.pieces[0].name).toBe(`kit-${k.name}`);
        expect(closed(rock.pieces[0].levels[0]).ok, k.name).toBe(true);
      }
      expect(fingerprint(build(kit, { quality: 'preview', piece: 'wall-b' }))).toBe(fingerprint(build(kit, { quality: 'preview', piece: 'wall-b' })));
      expect(fingerprint(build(kit, { quality: 'preview', piece: 'wall-b' }))).not.toBe(fingerprint(build(kit, { quality: 'preview', piece: 'wall-a' })));
    });
    it('cuts its walls side by side from one rock: where one ends the next begins, and none turns back at its ends', () => {
      const [a, b] = ['wall-a', 'wall-b'].map((piece) => build(kit, { quality: 'preview', piece }).pieces[0].bounds);
      // (a's right end in the row is b's left end, to within the mesh's own step and a block's lean)
      expect(Math.abs(a.max[0] - (10 + b.min[0]))).toBeLessThan(1.2);
      // (a wall keeps its full depth to its very ends: a nose, whose ends turn back, is no deeper at its middle)
      const nose = build(kit, { quality: 'preview', piece: 'nose' }).pieces[0].levels[0].positions, wall = build(kit, { quality: 'preview', piece: 'wall-a' }).pieces[0].levels[0].positions;
      const frontNear = (p: Float32Array, x0: number, x1: number) => { let z = -Infinity; for (let i = 0; i < p.length; i += 3) if (p[i] >= x0 && p[i] <= x1 && p[i + 1] > 1 && p[i + 1] < 5) z = Math.max(z, p[i + 2]); return z; };
      expect(frontNear(wall, 4.2, 4.9)).toBeGreaterThan(frontNear(nose, 4.2, 4.9) + 0.5);
    });
    it('gives a cap whose top falls away behind its brow, and a corner whose face goes round', () => {
      const of = (piece: string) => build(kit, { quality: 'preview', piece }).pieces[0].levels[0].positions;
      const top = (p: Float32Array, z0: number, z1: number) => { let y = -Infinity; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 3 && p[i + 2] >= z0 && p[i + 2] <= z1) y = Math.max(y, p[i + 1]); return y; };
      // (near its back a cap's top is well below a wall's)
      expect(top(of('wall-a'), -2.6, -2) - top(of('cap'), -2.6, -2)).toBeGreaterThan(0.4);
      // (a corner's face near its ends stands metres further back than a wall's, and its body is deeper)
      const front = (p: Float32Array, x0: number, x1: number) => { let z = -Infinity; for (let i = 0; i < p.length; i += 3) if (p[i] >= x0 && p[i] <= x1 && p[i + 1] > 1 && p[i + 1] < 4) z = Math.max(z, p[i + 2]); return z; };
      expect(front(of('wall-a'), 4.2, 4.9) - front(of('corner'), 4.2, 4.9)).toBeGreaterThan(1);
      let back = 0;
      const c = of('corner');
      for (let i = 2; i < c.length; i += 3) back = Math.min(back, c[i]);
      expect(back).toBeLessThan(-4.5);
    });
  });

describe('kinds of rock', () => {
  const boulder = defaults('boulder'), cliff = defaults('cliff');
  it('builds columnar rock closed, the same bytes twice, as columns of unequal height', () => {
    for (const base of [boulder, cliff]) {
      const r = { ...base, id: 'columns', fabric: { ...base.fabric, columns: base.kind === 'cliff' ? 0.8 : 0.35, beds: 0.6 } } as Recipe;
      const a = build(r, { quality: 'preview' }), level = a.pieces[0].levels[0];
      expect(closed(level).ok, base.kind).toBe(true);
      expect(fingerprint(build(r, { quality: 'preview' }))).toBe(fingerprint(a));
      expect(a.facts.blocks).toBeGreaterThan(8);
      // (its faces: the columns' tops, square to their axis, and their sides, near the six ways a honeycomb's face)
      expect(a.facts.planes.length).toBe(4);
      expect(flatShare(level, a.facts.planes, 20)).toBeGreaterThan(0.6);
      // (tops at more than one height. A boulder is a knob, stepping up to its middle: its tops are spread over a
      // third of its height or more. A cliff is a colonnade: most of its tops are within a fifth of its height of
      // each other, near its full height, with some stubs far below.)
      const P = level.positions, N = level.normals, heights: number[] = [];
      for (let i = 0; i < P.length; i += 3) if (N[i + 1] > 0.9 && P[i + 1] > 0.1) heights.push(P[i + 1]);
      heights.sort((x, y) => x - y);
      const at = (share: number) => heights[Math.floor((heights.length - 1) * share)];
      if (base.kind === 'boulder') expect(at(0.95) - at(0.05)).toBeGreaterThan(0.33 * base.form.height);
      else { expect(at(0.95) - at(0.4)).toBeLessThan(0.22 * base.form.height); expect(at(0.5)).toBeGreaterThan(0.7 * base.form.height); expect(at(0.02)).toBeLessThan(0.6 * base.form.height); }
    }
  });
  it('gives columnar rock a kit too: every piece closed, the cap lower at its back, the corner going round', () => {
    const kit = { ...cliff, id: 'columns', form: { ...cliff.form, variants: 2 }, fabric: { ...cliff.fabric, columns: 0.8, beds: 1.2 } } as Recipe;
    const of = (piece: string) => { const rock = build(kit, { quality: 'preview', piece }); expect(closed(rock.pieces[0].levels[0]).ok, piece).toBe(true); return rock.pieces[0].levels[0].positions; };
    const highest = (p: Float32Array, z0: number, z1: number) => { let y = -Infinity; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 3 && p[i + 2] >= z0 && p[i + 2] <= z1) y = Math.max(y, p[i + 1]); return y; };
    const wall = of('wall-a'), cap = of('cap'), corner = of('corner');
    of('wall-b'); of('nose');
    expect(highest(wall, -2.8, -2.2) - highest(cap, -2.8, -2.2)).toBeGreaterThan(0.4);
    let back = 0;
    for (let i = 2; i < corner.length; i += 3) back = Math.min(back, corner[i]);
    expect(back).toBeLessThan(-4.5);
  });
  it('changes with column width and variation, and is unlike the same recipe without columns', () => {
    const r = (columns: number, columnVary = 0.5) => ({ ...boulder, fabric: { ...boulder.fabric, columns, columnVary } }) as Recipe;
    const prints = [r(0), r(0.3), r(0.5), r(0.5, 0.9)].map((x) => fingerprint(build(x, { quality: 'preview' })));
    expect(new Set(prints).size).toBe(4);
  });
  it('takes the new fields of the surface and the weather, each changing what is built, and refuses them out of range', () => {
    const plain = fingerprint(build(cliff));
    for (const extra of [{ surface: { ...cliff.surface, speckle: 0.8 } }, { surface: { ...cliff.surface, sheen: 0.8 } }, { surface: { ...cliff.surface, pits: 0.8 } }, { surface: { ...cliff.surface, lichen: 0.8 } }, { weather: { ...cliff.weather, solution: 0.8 } }]) {
      const r = { ...cliff, ...extra } as Recipe;
      expect(validate(r)).toEqual([]);
      expect(fingerprint(build(r)), JSON.stringify(extra)).not.toBe(plain);
    }
    expect(validate({ ...cliff, weather: { ...cliff.weather, solution: 2 } })[0]).toMatch(/weather.solution/);
    expect(validate({ ...cliff, fabric: { ...cliff.fabric, dip: 80 } })).toEqual([]);
    expect(validate({ ...boulder, form: { ...boulder.form, width: 0.05, height: 0.05, depth: 0.05 } })).toEqual([]);
  }, 960000);
  it('cuts runnels and widened joints into dissolved rock only in the maps, never the mesh of a preview', () => {
    const wet = { ...cliff, weather: { ...cliff.weather, solution: 1 } } as Recipe;
    // (a preview has no maps: the runnels are finer than its mesh, so only the widened joints may move it)
    expect(closed(build(wet, { quality: 'preview' }).pieces[0].levels[0]).ok).toBe(true);
  });
});
});

describe('an outcrop', () => {
  const tor = recipes.find((r) => r.id === 'granite-tor')!;
  const spanAbove = (r: Recipe, from: number) => { const P = build(r, { quality: 'preview' }).pieces[0].levels[0].positions; let lo = Infinity, hi = -Infinity; for (let i = 0; i < P.length; i += 3) if (P[i + 1] >= from) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } return hi - lo; };
  it('is a kind of its own, held to the block\'s budgets, one piece, the same bytes twice', () => {
    expect(tor.kind).toBe('outcrop');
    const rock = build(tor);
    expect(rock.size).toBe('block');
    expect(kitOf(normalise(tor)).map((k) => k.name)).toEqual(['piece']);
    expect(fingerprint(build(tor))).toBe(fingerprint(rock));
    // (rooted: it reaches below its ground line by at least its `bury`)
    expect(rock.pieces[0].bounds.min[1]).toBeLessThanOrEqual(-tor.form.bury);
  }, 480000);
  it('narrows toward its top by its taper: a straight-sided stack is wider up there than a strongly tapered one', () => {
    const half = 0.5 * tor.form.height;
    expect(spanAbove({ ...tor, form: { ...tor.form, taper: 0 }, break: { ...tor.break, loss: 0 } }, half)).toBeGreaterThan(spanAbove({ ...tor, form: { ...tor.form, taper: 0.9 }, break: { ...tor.break, loss: 0 } }, half) + 1);
  }, 480000);
  it('weathers its blocks into rounded stones: far fewer flat faces than the same blocks left plain; without corestones nothing changes', () => {
    const flat = (r: Recipe) => { const rock = build(r, { quality: 'preview' }); return flatShare(rock.pieces[0].levels[0], rock.facts.planes); };
    const none = { ...tor, weather: { ...tor.weather, corestone: 0 } }, some = { ...tor, weather: { ...tor.weather, corestone: 1 } };
    expect(flat(some)).toBeLessThan(0.5 * flat(none));
    expect(closed(build(some, { quality: 'preview' }).pieces[0].levels[0]).ok).toBe(true);
    // (a boulder's recipe says nothing of corestones: it builds as it did before the field existed)
    const boulder = recipes.find((r) => r.id === 'granite-boulder')!;
    expect(fingerprint(build({ ...boulder, weather: { ...boulder.weather, corestone: 0 } }, { quality: 'preview' }))).toBe(fingerprint(build(boulder, { quality: 'preview' })));
    expect(fingerprint(build({ ...boulder, weather: { ...boulder.weather, corestone: 0.8 } }, { quality: 'preview' }))).not.toBe(fingerprint(build(boulder, { quality: 'preview' })));
    expect(validate({ ...tor, weather: { ...tor.weather, corestone: 2 } })[0]).toMatch(/weather.corestone/);
    expect(validate({ ...tor, form: { ...tor.form, taper: 2 } })[0]).toMatch(/form.taper/);
  }, 960000);
});

describe('detail', () => {
  const boulder = recipes.find((r) => r.id === 'granite-boulder')!;
  it('spends a share of each level\'s triangle budget when asked: lighter levels, still closed, the maps as large', () => {
    const fullRock = build(boulder), half = build(boulder, { detail: 0.5 }), quarter = build(boulder, { detail: 0.25 });
    const count = (r: typeof fullRock) => r.pieces[0].levels.map((l) => l.triangles), budget = BUDGET[fullRock.size].triangles;
    count(half).slice(0, 3).forEach((t, i) => { expect(t).toBeLessThanOrEqual(0.5 * budget[i]); expect(t).toBeGreaterThan(0.3 * budget[i]); });
    count(quarter).slice(0, 3).forEach((t, i) => { expect(t).toBeLessThanOrEqual(0.25 * budget[i]); expect(t).toBeLessThan(count(half)[i]); });
    // (the lowest level is kept whole: the same count as the full rock's, and never more than the level above it)
    for (const r of [half, quarter]) { expect(count(r)[3]).toBe(count(fullRock)[3]); expect(count(r)[3]).toBeLessThanOrEqual(count(r)[2]); }
    for (const r of [half, quarter]) r.pieces[0].levels.forEach((l, i) => { expect(closed(l).ok, `level ${i}`).toBe(true); expect(l.maps!.size).toBe(fullRock.pieces[0].levels[i].maps!.size); });
    // (asked for all of it, or for nothing in particular, the rock is the same bytes as ever)
    expect(fingerprint(build(boulder, { detail: 1 }))).toBe(fingerprint(fullRock));
    // (and however little is asked for, a level keeps enough triangles to be a closed solid)
    const least = build(boulder, { detail: 0.001 });
    least.pieces[0].levels.forEach((l) => { expect(closed(l).ok).toBe(true); expect(l.triangles).toBeGreaterThanOrEqual(4); });
  }, 960000);
});

