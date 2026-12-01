import { describe, expect, it } from 'vitest';
import { bakeShare, build, buildWith, defaults, fingerprint, type BakeTask, type Recipe } from '@crag/core';

// A build whose bake is shared out gives the bytes a plain build gives, however it is cut and wherever the shares
// are done. Here they are done in this thread, each task passed through a copy as a worker would receive it.
const stone: Recipe = { ...defaults('boulder'), id: 'share-stone', name: 'Share stone', form: { width: 0.7, height: 0.45, depth: 0.55, bury: 0.05 } };
const lichened: Recipe = { ...stone, id: 'share-lichen', seed: 7, surface: { ...defaults('boulder').surface, lichen: 0.6 } };
const copied = async (tasks: BakeTask[]) => tasks.map((t) => bakeShare(structuredClone(t)));
// (out of order, as workers would answer: the answers are still handed back in the order of the tasks)
const backwards = async (tasks: BakeTask[]) => tasks.map((t, i) => [i, t] as const).reverse().map(([i, t]) => [i, bakeShare(structuredClone(t))] as const).sort((a, b) => a[0] - b[0]).map(([, part]) => part);

describe('a build with its bake shared out', () => {
  it('gives the same bytes as a plain build, in one share, three or seven', async () => {
    const plain = fingerprint(build(stone));
    for (const shares of [1, 3, 7]) expect(fingerprint(await buildWith(stone, {}, copied, shares)), `${shares} shares`).toBe(plain);
  });
  it('gives the same bytes when the shares are done in another order, and for a rock with lichen', async () => {
    expect(fingerprint(await buildWith(lichened, {}, backwards, 4))).toBe(fingerprint(build(lichened)));
  });
  it('builds a preview here, with no tasks', async () => {
    let asked = 0;
    const rock = await buildWith(stone, { quality: 'preview' }, async (tasks) => { asked += tasks.length; return tasks.map(bakeShare); }, 4);
    expect(asked).toBe(0);
    expect(fingerprint(rock)).toBe(fingerprint(build(stone, { quality: 'preview' })));
  });
});
