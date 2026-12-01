import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, closed, kitOf, normalise, sizeClass, validate, type Recipe } from '@crag/core';
import { createCave } from '../src/cave';

const cave: Recipe = JSON.parse(readFileSync(new URL('../../../rocks/cave/limestone-cave/recipe.json', import.meta.url).pathname.replace(/%20/g, ' '), 'utf8'));

describe('a cave', () => {
  const r = normalise(cave), kit = kitOf(r), L = r.form.depth;
  it('is a kind of its own, held to a cliff piece\'s budgets, and gives ten pieces of one passage', () => {
    expect(validate(cave)).toEqual([]);
    expect(sizeClass(r)).toBe('cliff');
    expect(kit.map((k) => k.name)).toEqual(['mouth', 'tunnel', 'chamber', 'pillar', 'squeeze', 'rise', 'end', 'bend-left', 'bend-right', 'fork']);
    for (const k of kit) expect(k.role).toBe(k.name);
    // (each is read at its own place along the cave, so no two wander alike)
    expect(new Set(kit.map((k) => k.at)).size).toBe(kit.length);
    expect(validate({ ...cave, form: { ...cave.form, width: 40 } })[0]).toMatch(/form.width/);
  });
  it('builds every piece closed at every level, named after the recipe, rock all round a hollow', () => {
    for (const k of kit) {
      const rock = build(cave, { quality: 'preview', piece: k.name }), piece = rock.pieces[0];
      expect(piece.name).toBe(`limestone-cave-${k.name}`);
      expect(closed(piece.levels[0]), k.name).toMatchObject({ ok: true, openEdges: 0, pinched: 0 });
      // (rock under the floor by at least `bury`, and above the passage's roof)
      expect(piece.bounds.min[1]).toBeLessThanOrEqual(-r.form.bury + 1e-6);
      expect(piece.bounds.max[1]).toBeGreaterThan(r.form.height);
    }
  }, 480000);
  it('has a hollow to walk in: air along the passage, rock in its walls, under its floor and over its roof', () => {
    const f = createCave(r, 7, kit.find((k) => k.name === 'tunnel')!).field({ fine: false });
    for (const z of [-0.5, -L / 2, -L + 0.5]) {
      expect(f(0, 0.4 * r.form.height, z), `air at ${z}`).toBeGreaterThan(0.3);
      expect(f(0, -0.3, z), 'rock under the floor').toBeLessThan(0);
      expect(f(0, 1.5 * r.form.height, z), 'rock over the roof').toBeLessThan(0);
      expect(f(0.9 * r.form.width, 0.4 * r.form.height, z), 'rock in the wall').toBeLessThan(0);
    }
  });
  const named = (name: string) => createCave(r, 7, kit.find((k) => k.name === name)!);
  it('joins: every opening of every piece is one plain arch square to the passage, so any piece meets any other', () => {
    // The hollow read on a grid a centimetre inside an opening, across it and up it, in the opening's own frame.
    const ring = (c: ReturnType<typeof createCave>, port: { x: number; y: number; z: number; out: [number, number] }) => {
      const f = c.field({ fine: false }), out: number[] = [];
      // (as far to each side as every piece has rock: a bend's box ends a radius to one side of its front opening)
      for (let s = -0.8 * r.form.width; s <= 0.8 * r.form.width; s += 0.2) for (let y = 0.2; y <= 1.3 * r.form.height; y += 0.2) out.push(f(port.x - 0.01 * port.out[0] + s * port.out[1], port.y + y, port.z - 0.01 * port.out[1] - s * port.out[0]));
      return out;
    };
    const want = ring(named('tunnel'), named('tunnel').ports[0]);
    let openings = 0;
    for (const k of kit) { const c = createCave(r, 7, k); for (const port of c.ports) { openings++; ring(c, port).forEach((v, i) => expect(Math.abs(v - want[i]), `${k.name} at ${port.x},${port.z}`).toBeLessThan(0.006)); } }
    // (a mouth and an end have one opening, a fork three, the rest two)
    expect(openings).toBe(1 + 1 + 3 + 7 * 2);
  });
  it('gives each piece its shape: a chamber wide and high, a squeeze narrow and low, a rise climbing, a pillar standing, bends and a fork turning aside', () => {
    const air = (name: string, x: number, y: number, z: number) => named(name).field({ fine: false })(x, y, z) > 0;
    const w = r.form.width, h = r.form.height;
    // (in the middle of a chamber there is air where a tunnel has rock: well to the side, and well above its roof)
    expect(air('chamber', 0.85 * w, 0.4 * h, -L / 2)).toBe(true); expect(air('tunnel', 0.85 * w, 0.4 * h, -L / 2)).toBe(false);
    expect(air('chamber', 0, 1.45 * h, -L / 2)).toBe(true); expect(air('tunnel', 0, 1.45 * h, -L / 2)).toBe(false);
    // (in the middle of a squeeze there is rock where a tunnel has air: at head height, and a little to the side)
    expect(air('squeeze', 0, 0.75 * h, -L / 2)).toBe(false); expect(air('squeeze', 0.33 * w, 0.2 * h, -L / 2)).toBe(false);
    expect(air('squeeze', 0, 0.25 * h, -L / 2)).toBe(true);
    // (a rise's back opening is half the passage's height up, and there is rock under its floor there)
    const rise = named('rise');
    expect(rise.ports[1].y).toBeCloseTo(0.5 * h, 9);
    expect(air('rise', 0, 0.3 * h, -L + 0.3)).toBe(false); expect(air('rise', 0, 0.9 * h, -L + 0.3)).toBe(true);
    // (the pillar: rock at head height in the chamber where it stands, air beside it)
    expect(air('pillar', 0.35 * 0.5 * w, 0.5 * h, -L / 2)).toBe(false); expect(air('pillar', -0.6 * w, 0.5 * h, -L / 2)).toBe(true);
    // (a left bend's side opening is to the left looking in, a right bend's to the right; there is air at each)
    const left = named('bend-left'), right = named('bend-right');
    expect(left.ports[1].x).toBeLessThan(0); expect(left.ports[1].out).toEqual([-1, 0]);
    expect(right.ports[1].x).toBeGreaterThan(0); expect(right.ports[1].out).toEqual([1, 0]);
    expect(air('bend-left', left.ports[1].x + 0.3, 0.4 * h, left.ports[1].z)).toBe(true);
    expect(air('bend-right', right.ports[1].x - 0.3, 0.4 * h, right.ports[1].z)).toBe(true);
    // (and a bend has rock straight ahead, where a tunnel would run on)
    expect(air('bend-left', 0, 0.4 * h, -L)).toBe(false);
    // (a fork runs on and also opens to the left)
    const fork = named('fork');
    expect(fork.ports.length).toBe(3);
    expect(air('fork', 0, 0.4 * h, -L + 0.3)).toBe(true); expect(air('fork', fork.ports[2].x + 0.3, 0.4 * h, fork.ports[2].z)).toBe(true);
  });
  it('keeps its floor at or above its floor line everywhere, a fork\'s junction included', () => {
    // (read a centimetre above the floor line all over each piece's box, short of its faces and of a mouth's uneven front)
    for (const k of kit) { const c = createCave(r, 7, k), f = c.field({ fine: false }); for (let x = c.bounds.min[0] + 0.2; x <= c.bounds.max[0] - 0.2; x += 0.4) for (let z = c.bounds.min[2] + 0.2; z < (k.name === 'mouth' ? -1.6 : -0.1); z += 0.4) expect(f(x, 0.01, z), `${k.name} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThanOrEqual(0); }
  });
  it('closes at its end, and at its mouth is open right through with more rock standing round it', () => {
    const end = named('end'), mouth = named('mouth'), tunnel = named('tunnel');
    // (rock right across the passage's line just short of the end piece's back; air along it before that)
    expect(end.field({ fine: false })(0, 0.4 * r.form.height, -L + 0.3)).toBeLessThan(0);
    expect(end.field({ fine: false })(0, 0.4 * r.form.height, -1)).toBeGreaterThan(0);
    const m = mouth.field({ fine: false });
    for (let z = -L + 0.5; z <= -1; z += 0.5) expect(m(0, 0.4 * r.form.height, z), `the mouth at ${z}`).toBeGreaterThan(0);
    expect(mouth.bounds.max[0]).toBeGreaterThan(tunnel.bounds.max[0] + 0.5);
    expect(mouth.bounds.max[1]).toBeGreaterThan(tunnel.bounds.max[1] + 0.5);
  });
  it('builds the same bytes twice', () => {
    const a = build(cave, { quality: 'preview', piece: 'tunnel' }).pieces[0].levels[0], b = build(cave, { quality: 'preview', piece: 'tunnel' }).pieces[0].levels[0];
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
  }, 240000);
});
