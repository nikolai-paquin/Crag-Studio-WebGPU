import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUDGET, build, closed, defaults, fingerprint, normalise, sizeClass, validate, WORKS, type Recipe } from '@crag/core';

// A crag plinth: worked stone built up from living rock, one closed piece. Its recipe is the one in rocks/.
const read = (id: string): Recipe => JSON.parse(readFileSync(resolve(__dirname, `../../../rocks/masonry/${id}/recipe.json`), 'utf8'));

describe('crag plinth', () => {
  it('is a work of its own, added at the end of the list so stored recipes keep their meaning', () => {
    expect(WORKS[WORKS.length - 1]).toBe('crag-plinth');
    expect(WORKS.indexOf('plinth')).toBe(11);
    expect(validate(read('crag-plinth'))).toEqual([]);
    expect(sizeClass(normalise(read('crag-plinth')))).toBe('block');
    // (the new fields are the masonry's only, and do nothing to other kinds)
    expect(defaults('masonry').form.rock).toBe(1.2);
    expect(defaults('outcrop').form.rock).toBeUndefined();
  });
  it('builds one closed solid at four levels, inside a block\'s budget, reaching below its ground line with a level top', () => {
    const r = read('crag-plinth'), rock = build(r), levels = rock.pieces[0].levels, b = rock.pieces[0].bounds;
    expect(levels.length).toBe(4);
    levels.forEach((l, i) => {
      const c = closed(l);
      expect(c.ok, `level ${i}`).toBe(true);
      expect(c.volume, `level ${i}`).toBeGreaterThan(0);
      expect(l.triangles, `level ${i}`).toBeLessThanOrEqual(BUDGET.block.triangles[i]);
    });
    expect(b.min[1]).toBeLessThan(-0.5 * r.form.bury);
    expect(Math.abs(b.max[1] - r.form.height)).toBeLessThan(0.1);
    // (the rock stands forward of the wall's face, front and back)
    expect(b.max[2]).toBeGreaterThan(r.form.depth / 2 + 0.1);
    expect(b.min[2]).toBeLessThan(-r.form.depth / 2 - 0.1);
  }, 480000);
  it('gives the same bytes twice, and changes with how high the rock stands', () => {
    const r = read('crag-plinth'), a = build(r, { quality: 'preview' }), lower = build({ ...r, form: { ...r.form, rock: 0.8 } }, { quality: 'preview' });
    expect(fingerprint(a)).toBe(fingerprint(build(r, { quality: 'preview' })));
    expect(fingerprint(lower)).not.toBe(fingerprint(a));
    expect(closed(lower.pieces[0].levels[0]).ok).toBe(true);
  }, 240000);
  it('leaves the plain plinth and a plain wall as they were', () => {
    // (recorded by the gate before the crag plinth was added: tests/fingerprints.json)
    expect(fingerprint(build(read('bedrock-plinth')))).toBe('7ab327ffa915cd88');
    const wall: Recipe = { ...defaults('masonry'), id: 'm-wall', name: 'wall', seed: 3, form: { ...defaults('masonry').form, shape: 'wall', width: 3, height: 2.4, depth: 0.9, bury: 0.2 } };
    expect(fingerprint(build(wall))).toBe('11d9e0150fce5610');
  }, 480000);
});
