import { describe, expect, it } from 'vitest';
import { build, closed, defaults, fingerprint, kitOf, normalise, SHAPES, sizeClass, validate, WORKS, type Recipe } from '@crag/core';

// Every landform shape and every piece of worked stone, small, so the whole list builds in a test's time.
const land = (shape: string, more: Record<string, number> = {}): Recipe => ({ ...defaults('landform'), id: `t-${shape}`, name: shape, seed: 7, form: { ...defaults('landform').form, shape, width: 2.4, height: 2.2, depth: 2, bury: 0.3, ...more } });
const works = (shape: string): Recipe => ({ ...defaults('masonry'), id: `m-${shape}`, name: shape, seed: 3, form: { ...defaults('masonry').form, shape, width: 3, height: 2.4, depth: 0.9, bury: 0.2 } });

describe('landform', () => {
  it('is a kind of its own, with a shape, budgeted by its size', () => {
    expect(validate(land('arch'))).toEqual([]);
    expect(validate(land('teapot'))[0]).toMatch(/form.shape/);
    expect(sizeClass(normalise(land('stack')))).toBe('boulder');
    expect(sizeClass(normalise(land('stack', { height: 9 })))).toBe('block');
    expect(sizeClass(normalise(land('stack', { height: 0.6, width: 0.5, depth: 0.5 })))).toBe('stone');
    expect(sizeClass(normalise(land('face', { width: 15 })))).toBe('cliff');
    expect(kitOf(normalise(land('stack'))).map((k) => k.name)).toEqual(['piece']);
    expect(kitOf(normalise(land('stack', { variants: 3 }))).map((k) => k.name)).toEqual(['a', 'b', 'c']);
  });
  it('builds every shape as one closed solid that reaches below its ground line (a preview of each)', () => {
    const failed: string[] = [];
    for (const shape of SHAPES) { try { build(land(shape), { quality: 'preview' }); } catch (e) { failed.push(`${shape}: ${(e as Error).message}`); } }
    expect(failed).toEqual([]);
    for (const shape of SHAPES) {
      const rock = build(land(shape), { quality: 'preview' }), piece = rock.pieces[0], c = closed(piece.levels[0]);
      expect(c.ok, shape).toBe(true); expect(c.volume, shape).toBeGreaterThan(0);
      if (shape === 'curtain') { expect(piece.bounds.min[1], shape).toBeLessThan(-1); expect(piece.bounds.max[1], shape).toBeGreaterThan(0.25); }
      else { expect(piece.bounds.min[1], shape).toBeLessThanOrEqual(-0.3); expect(piece.bounds.max[1], shape).toBeGreaterThan(0.5); expect(piece.bounds.max[1], shape).toBeLessThan(3.2); }
    }
  }, 960000);
  it('builds four closed levels within a boulder\'s triangles, the same bytes twice, and a different rock from another seed', () => {
    const a = build(land('stack')), b = build(land('stack')), other = build({ ...land('stack'), seed: 8 });
    a.pieces[0].levels.forEach((l, i) => { expect(closed(l).ok, `level ${i}`).toBe(true); expect(l.triangles).toBeLessThanOrEqual([8000, 1200, 350, 80][i]); });
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(fingerprint(other)).not.toBe(fingerprint(a));
  }, 480000);
  it('cuts what its fields say: an arch has a hole through it, an undercut stack is narrower at its foot', () => {
    // (a hole: far less rock than the same fin without one)
    const volume = (r: Recipe) => closed(build(r, { quality: 'preview' }).pieces[0].levels[0]).volume;
    const fin = land('arch', { width: 6, height: 4, depth: 1.6, hole: 0 }), arch = land('arch', { width: 6, height: 4, depth: 1.6, hole: 0.8 });
    expect(volume(arch)).toBeLessThan(0.8 * volume(fin));
    expect(volume(land('stack', { undercut: 1 }))).toBeLessThan(volume(land('stack', { undercut: 0 })));
    expect(volume(land('face', { width: 6, height: 4, depth: 3, bench: 1 }))).toBeLessThan(volume(land('face', { width: 6, height: 4, depth: 3, bench: 0 })));
  }, 480000);
});

describe('masonry', () => {
  it('gives a kit of six pieces from one recipe, or one piece', () => {
    expect(validate(works('kit'))).toEqual([]);
    expect(kitOf(normalise(works('kit'))).map((k) => k.name)).toEqual(['wall', 'corner', 'tower', 'battlement', 'slit', 'gate']);
    expect(kitOf(normalise(works('ruin'))).map((k) => k.name)).toEqual(['piece']);
    expect(WORKS.length).toBe(13);
  });
  it('builds every piece as one closed solid (a preview of each), an opening taking rock out of a wall', () => {
    const volume = new Map<string, number>();
    for (const part of kitOf(normalise(works('kit')))) { const c = closed(build(works('kit'), { quality: 'preview', piece: part.name }).pieces[0].levels[0]); expect(c.ok, part.name).toBe(true); volume.set(part.name, c.volume); }
    for (const shape of ['ruin', 'steps', 'paving', 'bridge', 'plinth']) expect(closed(build(works(shape), { quality: 'preview' }).pieces[0].levels[0]).ok, shape).toBe(true);
    expect(volume.get('gate')!).toBeLessThan(0.95 * volume.get('wall')!);
    expect(volume.get('slit')!).toBeLessThan(volume.get('wall')!);
  }, 960000);
  it('builds a wall at four closed levels, the same bytes twice', () => {
    const a = build(works('wall')), b = build(works('wall'));
    a.pieces[0].levels.forEach((l, i) => expect(closed(l).ok, `level ${i}`).toBe(true));
    expect(fingerprint(a)).toBe(fingerprint(b));
  }, 480000);
  it('turns its arches in voussoirs and still builds a gate and a bridge closed at four levels, leaving a plain wall as it was', () => {
    for (const shape of ['gate', 'bridge']) {
      const r = shape === 'gate' ? works('kit') : works('bridge'), a = build(r, shape === 'gate' ? { piece: 'gate' } : {}), levels = a.pieces[0].levels;
      expect(levels.length, shape).toBe(4);
      levels.forEach((l, i) => { const c = closed(l); expect(c.ok, `${shape} level ${i}`).toBe(true); expect(c.volume, `${shape} level ${i}`).toBeGreaterThan(0); });
      expect(fingerprint(a), shape).toBe(fingerprint(build(r, shape === 'gate' ? { piece: 'gate' } : {})));
    }
    // (recorded before the arches were given voussoirs: a piece without an arch must not change by a byte)
    expect(fingerprint(build(works('wall')))).toBe('11d9e0150fce5610');
  }, 960000);
});
