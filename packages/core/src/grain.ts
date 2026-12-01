// Fine grain: a small square picture of rough stone surface that tiles, laid over a rock when the eye is closer than
// the rock's own baked maps can serve (PLAN.md 3.9). It is made here, from the whole-number hashes, so that the same
// seed gives the same bytes everywhere; the adapter lays it from three sides (packages/three/src/detail.ts).
//
// The surface is value noise on a square lattice that wraps at the picture's edge (K. Perlin, "An image
// synthesizer", SIGGRAPH 1985), summed over four fine octaves, the finest nearly as strong as the coarsest (a rough,
// granular face rather than a rolling one: the rock's own maps already hold everything broader), with small pits
// knocked out of it where a lattice's hash falls below a threshold (the grains that have fallen out of a weathered
// face).
import { unit3 } from './noise';

/** A tiling grain picture. */
export interface Grain {
  /** Its side, pixels. */
  size: number;
  /** RGBA, row by row: red the surface's height (0 the deepest pit, 255 the highest grain); green and blue how fast
   * that height climbs along the picture's x and y (128 is level; see `slope`); alpha 255. */
  data: Uint8Array;
  /** What green and blue stand for: at 0 and 255 the height (as a share of its whole range) climbs by minus and
   * plus this much over one whole side of the picture. */
  slope: number;
}

const fade = (t: number) => t * t * (3 - 2 * t), SLOPE = 64;

/** The grain picture for a seed: `size` pixels a side (a power of two from 64 to 512; 256 if not given). */
export function grain(seed: number, size = 256): Grain {
  const S = Math.min(512, Math.max(64, 1 << Math.round(Math.log2(Math.max(1, size))))), s = seed | 0, h = new Float64Array(S * S);
  // (a lattice of `cells` points a side, wrapped, read with a smooth fade between points)
  const lattice = (x: number, y: number, cells: number, layer: number) => {
    const fx = (x / S) * cells, fy = (y / S) * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fade(fx - x0), ty = fade(fy - y0);
    const at = (i: number, j: number) => unit3(((i % cells) + cells) % cells, ((j % cells) + cells) % cells, layer, s);
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return a + (b - a) * tx + (c - a + (a - b + d - c) * tx) * ty;
  };
  let low = Infinity, high = -Infinity;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, weight = 1;
    for (let o = 0, cells = 16; o < 4 && cells * 2 <= S; o++, cells *= 2, weight *= 0.78) v += weight * (lattice(x, y, cells, o) - 0.5);
    // (pits: one lattice cell in nine, a round hollow about its middle, as deep as a coarse grain is high)
    const cells = S >> 3, cx = Math.floor((x / S) * cells), cy = Math.floor((y / S) * cells);
    if (unit3(cx, cy, 17, s) < 0.11) {
      const px = (x / S) * cells - cx - 0.5, py = (y / S) * cells - cy - 0.5, r = 0.22 + 0.2 * unit3(cx, cy, 18, s), d = (px * px + py * py) / (r * r);
      if (d < 1) v -= 0.9 * (1 - d) * (1 - d);
    }
    h[y * S + x] = v; low = Math.min(low, v); high = Math.max(high, v);
  }
  const data = new Uint8Array(S * S * 4), span = high - low || 1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const at = (i: number, j: number) => (h[(((j % S) + S) % S) * S + (((i % S) + S) % S)] - low) / span, i = (y * S + x) * 4;
    // (the climb, from the pixels either side, wrapped at the edge like the height)
    const dx = ((at(x + 1, y) - at(x - 1, y)) / 2) * S, dy = ((at(x, y + 1) - at(x, y - 1)) / 2) * S;
    data[i] = Math.round(255 * at(x, y));
    data[i + 1] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, dx / SLOPE)));
    data[i + 2] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, dy / SLOPE)));
    data[i + 3] = 255;
  }
  return { size: S, data, slope: SLOPE };
}
