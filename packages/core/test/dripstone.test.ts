import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, closed, fingerprint, kitOf, normalise, silhouette, sizeClass, validate, type Recipe } from '@crag/core';

const drip: Recipe = JSON.parse(readFileSync(new URL('../../../rocks/dripstone/cave-dripstone/recipe.json', import.meta.url).pathname.replace(/%20/g, ' '), 'utf8'));

describe('dripstone', () => {
  const r = normalise(drip), kit = kitOf(r), h = r.form.height, bury = r.form.bury;
  it('is a kind of its own with few fields, sized as a boulder, and gives a stalagmite, a stalactite and a column', () => {
    expect(validate(drip)).toEqual([]);
    expect(sizeClass(r)).toBe('boulder');
    expect(kit.map((k) => k.name)).toEqual(['stalagmite', 'stalactite', 'column']);
    // (it has no beds or joints to set: a fabric field is refused)
    expect(validate({ ...drip, fabric: { beds: 1 } } as unknown as Recipe)[0]).toMatch(/fabric/);
    expect(validate({ ...drip, form: { ...drip.form, height: 60 } })[0]).toMatch(/form.height/);
  });
  const built = kit.map((k) => build(drip, { piece: k.name }));
  it('builds each closed at every level within a boulder\'s triangles, and the same bytes twice', () => {
    built.forEach((rock, i) => {
      expect(rock.pieces[0].name).toBe(`cave-dripstone-${kit[i].name}`);
      rock.pieces[0].levels.forEach((l, n) => { expect(closed(l).ok, `${kit[i].name} level ${n}`).toBe(true); expect(l.triangles).toBeLessThanOrEqual([8000, 1200, 350, 80][n]); });
    });
    expect(fingerprint(build(drip, { piece: 'stalactite' }))).toBe(fingerprint(built[1]));
  }, 480000);
  it('stands a stalagmite on the floor, hangs a stalactite from the roof, and runs a column from one to the other', () => {
    const [mite, tite, column] = built.map((b) => b.pieces[0].bounds);
    // (a stalagmite: its height above the floor line, and `bury` under it)
    expect(mite.max[1]).toBeGreaterThan(0.95 * h); expect(mite.max[1]).toBeLessThan(1.05 * h); expect(mite.min[1]).toBeLessThanOrEqual(-bury);
    // (a stalactite: all but its root below the roof line, where its origin is; slimmer than the stalagmite)
    expect(tite.min[1]).toBeLessThan(-0.7 * h); expect(tite.max[1]).toBeGreaterThanOrEqual(bury); expect(tite.max[1]).toBeLessThan(bury + 0.2);
    expect(tite.max[0] - tite.min[0]).toBeLessThan(mite.max[0] - mite.min[0]);
    // (a column: taller than either, into the floor below and the roof above)
    expect(column.max[1]).toBeGreaterThan(1.3 * h + bury - 0.05); expect(column.min[1]).toBeLessThanOrEqual(-bury);
  });
  it('keeps its shape down to its coarsest level: outline, box and volume', () => {
    built.forEach((rock, i) => {
      const L = rock.pieces[0].levels, v0 = closed(L[0]).volume;
      const span = (l: (typeof L)[number]) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let p = 0; p < l.positions.length; p++) { lo[p % 3] = Math.min(lo[p % 3], l.positions[p]); hi[p % 3] = Math.max(hi[p % 3], l.positions[p]); } return { lo, hi }; };
      const b0 = span(L[0]), b3 = span(L[3]), diagonal = Math.hypot(...b0.hi.map((v, a) => v - b0.lo[a]));
      expect(silhouette(L[0], L[3]), kit[i].name).toBeGreaterThanOrEqual(0.88);
      expect(Math.max(...b3.lo.map((v, a) => Math.abs(v - b0.lo[a])), ...b3.hi.map((v, a) => Math.abs(v - b0.hi[a]))) / diagonal, kit[i].name).toBeLessThanOrEqual(0.02);
      expect(Math.abs(closed(L[3]).volume - v0) / v0, kit[i].name).toBeLessThan(0.05);
    });
  });
  it('is more ringed and lumpy the rougher it is asked to be', () => {
    expect(fingerprint(build({ ...drip, break: { rough: 0 } } as Recipe, { quality: 'preview' }))).not.toBe(fingerprint(build(drip, { quality: 'preview' })));
  });
});

describe('dripstone in groups', () => {
  const many: Recipe = JSON.parse(readFileSync(new URL('../../../rocks/dripstone/dripstone-cluster/recipe.json', import.meta.url).pathname.replace(/%20/g, ' '), 'utf8'));
  const r = normalise(many), kit = kitOf(r), built = kit.map((k) => build(many, { piece: k.name }));
  it('gives a cluster and a fringe when asked for several growths together, held to a block\'s budgets', () => {
    expect(validate(many)).toEqual([]);
    expect(kit.map((k) => k.name)).toEqual(['cluster', 'fringe']);
    // (the owner's word of 2026-11-28: a cluster or a fringe has a block's triangles, 150 at its coarsest level)
    expect(sizeClass(r)).toBe('block');
    expect(sizeClass(normalise({ ...many, form: { ...many.form, group: 1 } }))).toBe('boulder');
    built.forEach((rock, i) => rock.pieces[0].levels.forEach((l, n) => { expect(closed(l).ok, `${kit[i].name} level ${n}`).toBe(true); expect(l.triangles).toBeLessThanOrEqual([16000, 2500, 700, 150][n]); }));
    expect(validate({ ...many, form: { ...many.form, group: 9 } })[0]).toMatch(/form.group/);
  }, 480000);
  it('stands a cluster on the floor wider than one stalagmite, and hangs a fringe from the roof along a line', () => {
    const [cluster, fringe] = built.map((b) => b.pieces[0].bounds), w = r.form.width;
    expect(cluster.max[1]).toBeGreaterThan(0.95 * r.form.height); expect(cluster.min[1]).toBeLessThanOrEqual(-r.form.bury);
    expect(cluster.max[0] - cluster.min[0]).toBeGreaterThan(2 * w);
    expect(fringe.min[1]).toBeLessThan(-0.6 * r.form.height); expect(fringe.max[1]).toBeLessThan(r.form.bury + 0.2);
    // (a fringe is long one way and narrow the other)
    expect(fringe.max[0] - fringe.min[0]).toBeGreaterThan(2 * (fringe.max[2] - fringe.min[2]));
    // (fewer growths, a narrower piece)
    const two = build({ ...many, form: { ...many.form, group: 2 } }, { quality: 'preview', piece: 'fringe' }).pieces[0].bounds;
    expect(two.max[0] - two.min[0]).toBeLessThan(fringe.max[0] - fringe.min[0] - 0.3);
  }, 240000);
  it('keeps its shape down to its coarsest level: outline, box and volume', () => {
    built.forEach((rock, i) => {
      const L = rock.pieces[0].levels, v0 = closed(L[0]).volume;
      const span = (l: (typeof L)[number]) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let p = 0; p < l.positions.length; p++) { lo[p % 3] = Math.min(lo[p % 3], l.positions[p]); hi[p % 3] = Math.max(hi[p % 3], l.positions[p]); } return { lo, hi }; };
      const b0 = span(L[0]), b3 = span(L[3]), diagonal = Math.hypot(...b0.hi.map((v, a) => v - b0.lo[a]));
      expect(silhouette(L[0], L[3]), kit[i].name).toBeGreaterThanOrEqual(0.88);
      expect(Math.max(...b3.lo.map((v, a) => Math.abs(v - b0.lo[a])), ...b3.hi.map((v, a) => Math.abs(v - b0.hi[a]))) / diagonal, kit[i].name).toBeLessThanOrEqual(0.02);
      expect(Math.abs(closed(L[3]).volume - v0) / v0, kit[i].name).toBeLessThan(0.05);
    });
  });
});
