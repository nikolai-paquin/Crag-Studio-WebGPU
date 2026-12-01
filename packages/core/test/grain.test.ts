import { describe, expect, it } from 'vitest';
import { grain } from '@crag/core';

describe('grain', () => {
  it('is the same bytes for the same seed, and others for another', () => {
    const a = grain(7), b = grain(7), c = grain(8);
    expect(a.size).toBe(256); expect(a.data.length).toBe(256 * 256 * 4);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    expect(Buffer.from(a.data).equals(Buffer.from(c.data))).toBe(false);
  });
  it('uses its whole range of height and tiles: the step across an edge is no larger than the steps inside', () => {
    const g = grain(3, 128), S = g.size, h = (x: number, y: number) => g.data[(y * S + x) * 4];
    let low = 255, high = 0, inside = 0, across = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { low = Math.min(low, h(x, y)); high = Math.max(high, h(x, y)); if (x) inside = Math.max(inside, Math.abs(h(x, y) - h(x - 1, y))); }
    for (let y = 0; y < S; y++) across = Math.max(across, Math.abs(h(0, y) - h(S - 1, y)), Math.abs(h(y, 0) - h(y, S - 1)));
    expect([low, high]).toEqual([0, 255]);
    expect(across).toBeLessThanOrEqual(inside);
  });
  it('takes a side from 64 to 512, a power of two', () => {
    expect(grain(1, 10).size).toBe(64); expect(grain(1, 100).size).toBe(128); expect(grain(1, 5000).size).toBe(512);
  });
});
