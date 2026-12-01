import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, closed, dress, normalise, validate, type Recipe } from '@crag/core';

const read = (path: string): Recipe => JSON.parse(readFileSync(new URL(`../../../rocks/${path}/recipe.json`, import.meta.url).pathname.replace(/%20/g, ' '), 'utf8'));
const stack = read('landform/sea-stack'), marble = read('boulder/marble-block'), slate = read('boulder/slate-slab'), wall = read('cliff/granite-kit'), drip = read('dripstone/cave-dripstone');

describe('dress', () => {
  it('puts a rock on a shape: the rock\'s surface, the shape\'s form, seed and block sizes', () => {
    const made = dress(stack, marble), n = normalise(made), was = normalise(stack);
    expect(validate(made)).toEqual([]);
    expect(made.id).toBe(stack.id); expect(made.kind).toBe('landform'); expect(made.seed).toBe(stack.seed);
    expect(made.form).toEqual(stack.form);
    // (the marble's own surface, with the stack's covers kept: its tide line, its salt, its lichen)
    expect(made.surface).toEqual({ ...marble.surface, waterline: stack.surface.waterline, salt: stack.surface.salt, lichen: stack.surface.lichen });
    expect(n.fabric.jointA).toBe(was.fabric.jointA); expect(n.fabric.jointB).toBe(was.fabric.jointB);
    // (nothing of the basalt is left: its pits are gone and the marble's veins are there)
    expect(n.surface.pits).toBe(0); expect(n.surface.veins).toBeGreaterThan(0); expect(n.surface.waterline).toBe(was.surface.waterline);
    // (and neither recipe is changed by it)
    expect(stack.surface.waterline).toBeGreaterThan(0);
  });
  it('takes how the rock\'s beds lie, and keeps a thin-bedded rock thin beside the shape\'s own joints', () => {
    const made = normalise(dress(stack, slate)), from = normalise(slate), was = normalise(stack);
    expect(made.fabric.dip).toBe(from.fabric.dip); expect(made.fabric.strike).toBe(from.fabric.strike);
    expect(made.fabric.beds / made.fabric.jointA).toBeCloseTo(from.fabric.beds / from.fabric.jointA, 2);
    expect(made.fabric.beds).toBeLessThan(was.fabric.beds);
    expect(made.weather.round).toBe(from.weather.round); expect(made.break.rough).toBe(from.break.rough);
  });
  it('works between any two kinds, leaving out what the shape\'s kind has no field for, and stays in range', () => {
    // (a cliff kit in marble: a kit still, with its own variants and batter)
    const kit = dress(wall, marble);
    expect(validate(kit)).toEqual([]); expect(kit.form).toEqual(wall.form); expect(kit.surface.colour).toBe(marble.surface.colour); expect(kit.surface.veins).toBe(marble.surface.veins); expect(kit.surface.speckle).toBeUndefined();
    // (dripstone has no fabric and no weathering: only the surface and the roughness cross)
    const grown = dress(drip, slate);
    expect(validate(grown)).toEqual([]); expect(grown.fabric ?? {}).toEqual(drip.fabric ?? {}); expect(grown.surface.colour).toBe(slate.surface.colour); expect(grown.surface.sheen).toBe(slate.surface.sheen);
    // (and a rock taken from dripstone gives a shape its surface and leaves its fabric alone)
    const odd = dress(stack, drip);
    expect(validate(odd)).toEqual([]); expect(normalise(odd).fabric.dip).toBe(normalise(stack).fabric.dip);
  });
  it('builds: a sea stack in marble and in slate are closed solids, unlike each other and unlike the first', () => {
    const shapes = [stack, dress(stack, marble), dress(stack, slate)].map((r) => build(r, { quality: 'preview' }).pieces[0].levels[0]);
    for (const s of shapes) expect(closed(s).ok).toBe(true);
    expect(Array.from(shapes[1].colours!)).not.toEqual(Array.from(shapes[0].colours!));
    expect(shapes[2].positions.length === shapes[0].positions.length && Array.from(shapes[2].positions).every((v, i) => v === shapes[0].positions[i])).toBe(false);
  }, 240000);
});
