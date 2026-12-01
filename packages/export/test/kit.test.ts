import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, kitOf, normalise, type Recipe } from '@crag/core';
import { kitEntry, kitFile } from '../src/kit';

const cave: Recipe = JSON.parse(readFileSync(new URL('../../../rocks/cave/limestone-cave/recipe.json', import.meta.url).pathname.replace(/%20/g, ' '), 'utf8'));

describe('the kit file', () => {
  it('lists each piece with its file, role, box, triangles at each level, and a cave piece\'s openings', () => {
    const r = normalise(cave), kit = kitOf(r), parts = kit.slice(0, 2).map((k) => kitEntry(k, build(cave, { piece: k.name, detail: 0.2 })));
    const file = kitFile(r, parts);
    expect(file).toMatchObject({ generator: 'crag', id: 'limestone-cave', width: r.form.width, height: r.form.height, depth: r.form.depth, bury: r.form.bury });
    expect(typeof file.joins).toBe('string');
    expect(file.pieces.map((p) => [p.name, p.file, p.role])).toEqual([['mouth', 'limestone-cave-mouth.glb', 'mouth'], ['tunnel', 'limestone-cave-tunnel.glb', 'tunnel']]);
    for (const p of file.pieces) { expect(p.triangles.length).toBe(4); expect(p.min.length).toBe(3); expect(p.max[1]).toBeGreaterThan(r.form.height); }
    // (a tunnel opens front and back; a mouth's one opening is its back)
    expect(file.pieces[1].ports!.map((q) => q.out)).toEqual([[0, 1], [0, -1]]);
    expect(file.pieces[0].ports!.length).toBe(1);
    // (and it is plain data: it survives being written and read)
    expect(JSON.parse(JSON.stringify(file))).toEqual(file);
  }, 480000);
});
