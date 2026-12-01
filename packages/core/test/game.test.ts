import { describe, expect, it } from 'vitest';
import { build, closed, collide, defaults, hull, standCave, standLine, type Recipe, type StandPiece } from '@crag/core';

describe('hull', () => {
  it('wraps a cloud of points in a closed convex mesh that holds every point offered to it', () => {
    // (a lumpy ball of 400 points, from whole-number arithmetic so the test is the same everywhere)
    const pts: number[] = [];
    for (let i = 0; i < 400; i++) { const a = i * 2.399963, y = 1 - (2 * (i + 0.5)) / 400, r = Math.sqrt(1 - y * y), k = 1 + 0.3 * (((i * 7919) % 97) / 97); pts.push(2 * k * r * Math.cos(a), k * y, k * r * Math.sin(a)); }
    const h = hull(pts, 40), n = h.positions.length / 3;
    expect(n).toBeGreaterThan(12); expect(n).toBeLessThanOrEqual(46); expect(h.indices.length % 3).toBe(0);
    // (closed: every edge is used once each way)
    const edges = new Map<string, number>();
    for (let t = 0; t < h.indices.length; t += 3) for (let e = 0; e < 3; e++) { const a = h.indices[t + e], b = h.indices[t + ((e + 1) % 3)]; edges.set(`${a},${b}`, (edges.get(`${a},${b}`) ?? 0) + 1); }
    for (const [key, count] of edges) { const [a, b] = key.split(','); expect(count).toBe(1); expect(edges.get(`${b},${a}`)).toBe(1); }
    // (convex, faces outward: no corner of the hull lies in front of any of its faces)
    const P = (i: number) => [h.positions[3 * i], h.positions[3 * i + 1], h.positions[3 * i + 2]];
    let worst = 0;
    for (let t = 0; t < h.indices.length; t += 3) {
      const a = P(h.indices[t]), b = P(h.indices[t + 1]), c = P(h.indices[t + 2]), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...nrm);
      for (let i = 0; i < n; i++) { const p = P(i); worst = Math.max(worst, (nrm[0] * (p[0] - a[0]) + nrm[1] * (p[1] - a[1]) + nrm[2] * (p[2] - a[2])) / len); }
    }
    expect(worst).toBeLessThan(1e-4);
    // (and it reaches as far as the points do along each axis)
    for (let axis = 0; axis < 3; axis++) { let far = -Infinity, got = -Infinity; for (let i = 0; i < 400; i++) far = Math.max(far, pts[3 * i + axis]); for (let i = 0; i < n; i++) got = Math.max(got, h.positions[3 * i + axis]); expect(got).toBeCloseTo(far, 5); }
  });
  it('falls back to the box for points that make no solid, and gives a built piece its box and a hull within it', () => {
    expect(hull([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]).positions.length).toBe(24);
    const recipe: Recipe = { ...defaults('boulder'), id: 'c', name: 'C', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 } }, piece = build(recipe).pieces[0], c = collide(piece);
    expect(c.box.min).toEqual(piece.bounds.min);
    expect(c.hull.positions.length / 3).toBeLessThanOrEqual(46);
    for (let i = 0; i < c.hull.positions.length; i++) { expect(c.hull.positions[i]).toBeGreaterThanOrEqual(piece.bounds.min[i % 3] - 0.05); expect(c.hull.positions[i]).toBeLessThanOrEqual(piece.bounds.max[i % 3] + 0.05); }
  });
});

describe('standLine', () => {
  const kit: StandPiece[] = [{ id: 'a', kind: 'cliff', width: 10, height: 7, depth: 3, role: 'wall' }, { id: 'b', kind: 'cliff', width: 10, height: 7, depth: 3, role: 'wall' }, { id: 'nose', kind: 'cliff', width: 10, height: 7, depth: 3, role: 'nose' }, { id: 'corner', kind: 'cliff', width: 10, height: 7, depth: 3, role: 'corner' }];
  it('stands walls along a straight line, a nose at each end, all facing the side asked for', () => {
    const stood = standLine([[0, 0], [90, 0]], 'right', kit);
    expect(stood.length).toBe(10);
    expect(stood[0].piece).toBe('nose'); expect(stood[9].piece).toBe('nose');
    expect(new Set(stood.slice(1, 9).map((s) => s.piece))).toEqual(new Set(['a', 'b']));
    // (walked east with the faces on the right: they look south, +z, which is a turn of nothing)
    for (const s of stood) { expect(s.turn).toBeCloseTo(0, 6); expect(s.z).toBeCloseTo(0, 6); expect(s.kind).toBe('cliff'); }
    for (let i = 1; i < stood.length; i++) expect(stood[i].x - stood[i - 1].x).toBeLessThanOrEqual(9.01);
    expect(standLine([[0, 0], [90, 0]], 'left', kit)[3].turn).toBeCloseTo(Math.PI, 6);
  });
  it('puts a corner piece where the face bends outward sharply, and none where it bends inward', () => {
    // (east then north with the faces on the right: the rock's corner points south-east, outward)
    const out = standLine([[0, 0], [50, 0], [50, -50]], 'right', kit), corners = out.filter((s) => s.piece === 'corner');
    expect(corners.length).toBe(1); expect(corners[0].x).toBeCloseTo(50, 6); expect(corners[0].z).toBeCloseTo(0, 6); expect(corners[0].turn).toBeCloseTo(Math.PI / 4, 6);
    expect(standLine([[0, 0], [50, 0], [50, 50]], 'right', kit).filter((s) => s.piece === 'corner').length).toBe(0);
  });
  it('follows the ground, each piece on the lower ground under its ends, and closes a ring with no noses', () => {
    const ground = (x: number) => 0.2 * x, stood = standLine([[0, 0], [60, 0]], 'right', kit, { ground, sink: 0.5 });
    for (const s of stood) expect(s.y).toBeCloseTo(0.2 * (s.x - 5) - 0.5, 6);
    const ring = standLine([[0, 0], [40, 0], [40, 40], [0, 40]], 'left', kit, { closed: true });
    expect(ring.some((s) => s.piece === 'nose')).toBe(false);
    expect(ring.filter((s) => s.piece === 'corner').length).toBe(4);
    expect(standLine([[0, 0], [60, 0]], 'right', kit, { vary: 1 })).toEqual(standLine([[0, 0], [60, 0]], 'right', kit, { vary: 1 }));
  });
});

describe('a tall face', () => {
  it('stands rows one above another, each higher, further back and slid half a step along', () => {
    const kit: StandPiece[] = [{ id: 'a', kind: 'cliff', width: 10, height: 8, depth: 3, role: 'wall' }], one = standLine([[0, 0], [90, 0]], 'right', kit), three = standLine([[0, 0], [90, 0]], 'right', kit, { tiers: 3 });
    expect(three.length).toBe(3 * one.length);
    for (const row of [0, 1, 2]) { const mine = three.filter((s) => s.row === row); expect(mine.length).toBe(one.length); for (const s of mine) { expect(s.y).toBeCloseTo(6 * row, 6); expect(s.z).toBeCloseTo(-row, 6); } }
    expect(three.filter((s) => s.row === 1)[0].x - three.filter((s) => s.row === 0)[0].x).toBeCloseTo(4.5, 6);
  });
});

describe('standCave', () => {
  const kit = ['mouth', 'tunnel', 'chamber', 'squeeze', 'pillar', 'end'].map((role) => ({ id: `cave-${role}`, role, width: 4.5, depth: 8 }));
  it('stands a mouth looking out, tunnel behind it for as far as the cave reaches, and an end', () => {
    // (a cave looking east, 5 m across, reaching 40 m into the hill)
    const stood = standCave({ x: 100, z: 20, facing: Math.PI / 2, across: 5, reach: 40, y: 12 }, kit), k = 5 / 4.5;
    expect(stood[0].piece).toBe('cave-mouth'); expect(stood[stood.length - 1].piece).toBe('cave-end');
    expect(stood.length).toBe(5);
    stood.forEach((s, i) => { expect(s.kind).toBe('cave'); expect(s.y).toBe(12); expect(s.scale).toEqual([k, k, k]); expect(s.turn).toBeCloseTo(Math.PI / 2, 6); expect(s.x).toBeCloseTo(100 - i * 8 * k, 6); expect(s.z).toBeCloseTo(20, 6); });
    // (never scaled by more than a quarter, and nothing without the three pieces a cave needs)
    expect(standCave({ x: 0, z: 0, facing: 0, across: 20, reach: 10 }, kit)[0].scale[0]).toBe(1.25);
    expect(standCave({ x: 0, z: 0, facing: 0, across: 5, reach: 10 }, kit.slice(1))).toEqual([]);
  });
});

describe('a set of stones', () => {
  it('gives several different stones from one recipe, each closed, the first the same as with no set', () => {
    const one: Recipe = { ...defaults('boulder'), id: 's', name: 'S', form: { width: 0.5, height: 0.35, depth: 0.45, bury: 0.04 } }, set: Recipe = { ...one, form: { ...one.form, variants: 3 } };
    const a = build(set, { piece: 'a' }), b = build(set, { piece: 'b' }), c = build(set, { piece: 'c' });
    expect([a, b, c].map((r) => r.pieces[0].name)).toEqual(['s-a', 's-b', 's-c']);
    for (const r of [a, b, c]) for (const l of r.pieces[0].levels) expect(closed(l).ok).toBe(true);
    expect(Array.from(a.pieces[0].levels[0].positions)).toEqual(Array.from(build(one).pieces[0].levels[0].positions));
    expect(Array.from(b.pieces[0].levels[3].positions)).not.toEqual(Array.from(a.pieces[0].levels[3].positions));
    expect(Array.from(c.pieces[0].levels[3].positions)).not.toEqual(Array.from(b.pieces[0].levels[3].positions));
  }, 240000);
});
