// Baking: the fine surface (the field with its joints opened, its edges rounded and its grain) is carried onto a
// level's few triangles as maps, so the detail costs nothing at run time.
//
// - Each texel finds its point on the level's surface and looks along the level's normal for the fine surface, as in
//   J. Cohen, M. Olano and D. Manocha, "Appearance-preserving simplification" (SIGGRAPH 1998), and P. Cignoni,
//   C. Montani, C. Rocchini and R. Scopigno, "A general method for preserving attribute values on simplified meshes"
//   (IEEE Visualization 1998). The search steps by the field's own value (J. C. Hart, "Sphere tracing", The Visual
//   Computer, 1996), since near the surface the field is about the distance to it.
// - The normal is the field's gradient there, written in the level's tangent frame (M. Mikkelsen, "Simulation of
//   wrinkled surfaces revisited", 2008).
// - Ambient occlusion is read from the field: a few steps out along the normal, and how much nearer the surface is
//   at each than it would be over open ground (the obscurance of S. Zhukov, A. Iones and G. Kronin, "An ambient light
//   illumination model", Eurographics Workshop on Rendering, 1998, measured on a distance field as in A. Evans, "Fast
//   approximations for global illumination on dynamic scenes", SIGGRAPH 2006 course).
// - Texels beside a chart are filled from it, so a blurred or minified map never shows the background at a seam.
import { hyp } from './kit';
import type { HeldField } from './mass';
import { type Shade, toSrgb8 } from './surface';
import type { Unwrapped } from './unwrap';

/** A level's baked maps, each `size` x `size`, four bytes a texel, first row at v = 0. */
export interface Maps {
  size: number;
  /** Colour, sRGB. */
  colour: Uint8Array;
  /** The surface's direction in the level's tangent frame (x right, y up the picture, z out). */
  normal: Uint8Array;
  /** Red ambient occlusion, green roughness, blue metalness: the packing glTF expects. */
  orm: Uint8Array;
  /** Red height (128 on the level's own surface), green the vein mask, blue the foot mask (255 at and below the ground line).
   * The height is written as its square root: with v = red / 127.5 - 1, it is v * |v| * heightRange metres. */
  height: Uint8Array;
  /** The height that red 0 and 255 stand for: minus and plus this many metres. */
  heightRange: number;
  /** The share of texels that lie in a chart, and the share of those claimed by more than one triangle's inside. */
  cover: number;
  overlap: number;
}

/** A grain: a height at a point, metres; `ny` and `open` as for the colour (see Shade), 1 when not given. */
export type Grain = (x: number, y: number, z: number, ny?: number, open?: number) => number;

export interface BakeOptions {
  size: number; gutter: number;
  /** The fine surface, and its grain as a height (read only for the normal's direction, so the other maps stay smooth).
   * The grain is also told the upward part of the surface's direction there and how open to the sky it is (as the
   * colour is), for what grows only where those allow. */
  fine: HeldField; grain: Grain; shade: Shade;
  /** How far along the normal to look for the fine surface, and how far out the occlusion reads, metres. */
  search: number; reach: number;
  /** The height over which the foot mask fades above the ground line, metres. */
  foot: number;
}

// The bake is three steps, so that the costly one can be shared out among workers and still give the same bytes:
//   claim()   which triangle each texel belongs to, and where in it: quick, and done the same by whoever does it
//   texels()  each claimed texel worked out from the field, by itself, touching nothing but its own answer: nearly
//             all the time goes here, and any share of the texels may be done anywhere, in any order
//   finish()  the answers put in their places, the height scaled, the gutters and the empty texels filled: once
// bake() is the three in a row. buildWith() (build.ts) hands texels() out in shares.

/** Which texels a level's triangles claim: for the k-th claim, the texel, its triangle's three corners and the
 * texel's three weights in it. `owner` is each texel's triangle (-1: none); `overlaps` counts texels wanted by two. */
export interface Claims { count: number; texel: Int32Array; corner: Int32Array; weight: Float64Array; owner: Int32Array; overlaps: number }

/** The answers for a share of the claims, one after another in the share's own order: four bytes of colour, of
 * direction and of occlusion and roughness each, the foot mask, and how far along the normal the fine surface lay. */
export interface BakedShare { colour: Uint8Array; normal: Uint8Array; orm: Uint8Array; foot: Uint8Array; lift: Float32Array }

export function bake(level: Unwrapped, o: BakeOptions): Maps {
  const claims = claim(level, o.size);
  return finish(o.size, o.gutter, claims, [texels(level, o, claims, 0, 1)], 1);
}

/** Works out every `step`-th claimed texel, starting with the `from`-th. */
export function texels(level: Unwrapped, o: BakeOptions, claims: Claims, from: number, step: number): BakedShare {
  const { positions: P, normals: N, tangents: T } = level, m = from < claims.count ? Math.ceil((claims.count - from) / step) : 0;
  const colour = new Uint8Array(m * 4), normal = new Uint8Array(m * 4), orm = new Uint8Array(m * 4), footOut = new Uint8Array(m), lift = new Float32Array(m);
  const f = o.fine, fg = o.grain, eps = Math.max(0.0015, 0.5 / level.density), rgb = new Float64Array(4);
  const texel = (i: number, w0: number, w1: number, w2: number, a: number, b: number, c: number) => {
    const at = (arr: Float32Array, k: number, step: number) => arr[a * step + k] * w0 + arr[b * step + k] * w1 + arr[c * step + k] * w2;
    let nx = at(N, 0, 3), ny = at(N, 1, 3), nz = at(N, 2, 3);
    const nl = hyp(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const px = at(P, 0, 3), py = at(P, 1, 3), pz = at(P, 2, 3);
    // Along the normal to the fine surface. (The march and the slope are read close round one point: the field's slow
    // parts are held as they are there.)
    f.hold(px, py, pz);
    let t = 0, hit = false;
    for (let step = 0; step < 40; step++) {
      const v = f(px + nx * t, py + ny * t, pz + nz * t);
      if (Math.abs(v) < 2e-4) { hit = true; break; }
      t -= v * 0.55;
      if (t > o.search || t < -o.search) break;
    }
    // (no fine surface found within reach: the texel takes the level's own surface)
    if (!hit) t = 0;
    const qx = px + nx * t, qy = py + ny * t, qz = pz + nz * t;
    // The surface's direction: the field's slope, from four points at the corners of a small tetrahedron (as many
    // readings as there are unknowns and one to spare, where the six of central differences cost half as much again).
    const a0 = f(qx + eps, qy - eps, qz - eps), a1 = f(qx - eps, qy - eps, qz + eps), a2 = f(qx - eps, qy + eps, qz - eps), a3 = f(qx + eps, qy + eps, qz + eps);
    let gx = a0 - a1 - a2 + a3, gy = -a0 - a1 + a2 + a3, gz = -a0 + a1 - a2 + a3;
    const gl = hyp(gx, gy, gz), ux = gl > 1e-12 ? gx / gl : nx, uy = gl > 1e-12 ? gy / gl : ny, uz = gl > 1e-12 ? gz / gl : nz;
    f.release();
    // (the occlusion is read before the grain, which is told it and which way is up: lichen's relief is made only where
    // its colour is)
    let shut = 0;
    for (let k = 1; k <= 3; k++) { const d = (o.reach * k) / 3, v = f(qx + ux * d, qy + uy * d, qz + uz * d); shut += Math.max(0, d - v) / d; }
    const ao = Math.max(0, 1 - 0.95 * (shut / 3));
    // (the grain's slope is added for the normal picture only)
    const b0 = fg(qx + eps, qy - eps, qz - eps, uy, ao), b1 = fg(qx - eps, qy - eps, qz + eps, uy, ao), b2 = fg(qx - eps, qy + eps, qz - eps, uy, ao), b3 = fg(qx + eps, qy + eps, qz + eps, uy, ao);
    let hx = gx + b0 - b1 - b2 + b3, hy = gy - b0 - b1 + b2 + b3, hz = gz - b0 + b1 - b2 + b3;
    const hl = hyp(hx, hy, hz);
    gx = ux; gy = uy; gz = uz;
    if (hl > 1e-12) { hx /= hl; hy /= hl; hz /= hl; } else { hx = gx; hy = gy; hz = gz; }
    // The level's frame at this texel: tangent made square to the normal, bitangent = normal x tangent.
    let tx = at(T, 0, 4), ty = at(T, 1, 4), tz = at(T, 2, 4);
    const td = tx * nx + ty * ny + tz * nz;
    tx -= nx * td; ty -= ny * td; tz -= nz * td;
    const tl = hyp(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    let lx = hx * tx + hy * ty + hz * tz, ly = hx * bx + hy * by + hz * bz, lz = hx * nx + hy * ny + hz * nz;
    if (lz < 0.08) { lz = 0.08; const l = hyp(lx, ly, lz); lx /= l; ly /= l; lz /= l; }
    normal[i * 4] = Math.round(127.5 + 127.5 * lx); normal[i * 4 + 1] = Math.round(127.5 + 127.5 * ly); normal[i * 4 + 2] = Math.round(127.5 + 127.5 * lz); normal[i * 4 + 3] = 255;
    o.shade(qx - gx * 0.002, qy - gy * 0.002, qz - gz * 0.002, gx, gy, gz, rgb, ao);
    // (only a little of the hollows' shade goes into the colour, for the dust and damp that gather there: the
    // occlusion map already dims the sky's light in them, and darkening both made shaded rock near black)
    const dirt = 0.9 + 0.1 * ao;
    colour[i * 4] = toSrgb8(rgb[0] * dirt); colour[i * 4 + 1] = toSrgb8(rgb[1] * dirt); colour[i * 4 + 2] = toSrgb8(rgb[2] * dirt); colour[i * 4 + 3] = 255;
    orm[i * 4] = Math.round(255 * ao); orm[i * 4 + 1] = Math.round(255 * rgb[3]); orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 255;
    const foot = qy <= 0 ? 1 : qy >= o.foot ? 0 : 1 - (qy / o.foot) * (qy / o.foot) * (3 - (2 * qy) / o.foot);
    footOut[i] = Math.round(255 * foot);
    lift[i] = t;
  };
  for (let k = from, i = 0; k < claims.count; k += step, i++) texel(i, claims.weight[k * 3], claims.weight[k * 3 + 1], claims.weight[k * 3 + 2], claims.corner[k * 3], claims.corner[k * 3 + 1], claims.corner[k * 3 + 2]);
  return { colour, normal, orm, foot: footOut, lift };
}

/** Draws a level's triangles on its map and notes which texel each claims. */
export function claim(level: Unwrapped, S: number): Claims {
  const n = S * S, { uvs: UV, indices: I } = level, owner = new Int32Array(n).fill(-1), strict = new Uint8Array(n);
  let texel = new Int32Array(1 << 16), corner = new Int32Array(3 << 16), weight = new Float64Array(3 << 16), count = 0, overlaps = 0;
  const note = (i: number, w0: number, w1: number, w2: number, a: number, b: number, c: number) => {
    if (count === texel.length) { const t = new Int32Array(count * 2), cn = new Int32Array(count * 6), w = new Float64Array(count * 6); t.set(texel); cn.set(corner); w.set(weight); texel = t; corner = cn; weight = w; }
    texel[count] = i; corner[count * 3] = a; corner[count * 3 + 1] = b; corner[count * 3 + 2] = c; weight[count * 3] = w0; weight[count * 3 + 1] = w1; weight[count * 3 + 2] = w2; count++;
  };
  // Every triangle drawn on the map: first the texels whose middle lies inside it, then (for those no triangle
  // claimed) the ones within a texel of its edge.
  for (let pass = 0; pass < 2; pass++) for (let tri = 0; tri < I.length; tri += 3) {
    const a = I[tri], b = I[tri + 1], c = I[tri + 2];
    const x0 = UV[a * 2] * S, y0 = UV[a * 2 + 1] * S, x1 = UV[b * 2] * S, y1 = UV[b * 2 + 1] * S, x2 = UV[c * 2] * S, y2 = UV[c * 2 + 1] * S;
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(det) < 1e-12) continue;
    const pad = pass ? 1 : 0;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2) - pad)), maxX = Math.min(S - 1, Math.ceil(Math.max(x0, x1, x2) + pad));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2) - pad)), maxY = Math.min(S - 1, Math.ceil(Math.max(y0, y1, y2) + pad));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const i = y * S + x, cx = x + 0.5, cy = y + 0.5;
      let w1 = ((cx - x0) * (y2 - y0) - (x2 - x0) * (cy - y0)) / det, w2 = ((x1 - x0) * (cy - y0) - (cx - x0) * (y1 - y0)) / det, w0 = 1 - w1 - w2;
      if (pass === 0) {
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        if (owner[i] >= 0) { if (w0 > 1e-6 && w1 > 1e-6 && w2 > 1e-6 && strict[i]) overlaps++; continue; }
        strict[i] = w0 > 1e-6 && w1 > 1e-6 && w2 > 1e-6 ? 1 : 0;
      } else {
        if (owner[i] >= 0) continue;
        // (how far outside, in texels: the least weight times the triangle's height on that side is under a texel)
        const far = Math.min(w0 * Math.abs(det) / hyp(x2 - x1, y2 - y1), w1 * Math.abs(det) / hyp(x0 - x2, y0 - y2), w2 * Math.abs(det) / hyp(x1 - x0, y1 - y0));
        if (far < -0.75) continue;
        w0 = Math.max(0, w0); w1 = Math.max(0, w1); w2 = Math.max(0, w2);
        const s = w0 + w1 + w2; w0 /= s; w1 /= s; w2 /= s;
      }
      owner[i] = tri;
      note(i, w0, w1, w2, a, b, c);
    }
  }
  return { count, texel, corner, weight, owner, overlaps };
}

/** Puts the shares' answers in their places (the s-th of `step` shares holds every `step`-th claim from the s-th)
 * and fills what no triangle claimed. */
export function finish(S: number, gutter: number, claims: Claims, shares: BakedShare[], step: number): Maps {
  const n = S * S, { owner, overlaps } = claims;
  const colour = new Uint8Array(n * 4), normal = new Uint8Array(n * 4), orm = new Uint8Array(n * 4), height = new Uint8Array(n * 4), lift = new Float32Array(n);
  for (let k = 0; k < claims.count; k++) {
    const part = shares[k % step], j = (k - (k % step)) / step, i = claims.texel[k];
    for (let c = 0; c < 4; c++) { colour[i * 4 + c] = part.colour[j * 4 + c]; normal[i * 4 + c] = part.normal[j * 4 + c]; orm[i * 4 + c] = part.orm[j * 4 + c]; }
    height[i * 4 + 1] = 0; height[i * 4 + 2] = part.foot[j]; height[i * 4 + 3] = 255;
    lift[i] = part.lift[j];
  }
  let covered = 0, range = 1e-4;
  for (let i = 0; i < n; i++) if (owner[i] >= 0) { covered++; range = Math.max(range, Math.abs(lift[i])); }
  // (the square root of its share of the range, with its sign: most of a level lies within millimetres of its own
  // surface and a few places far from it, so that a straight scale to the farthest left the cracks one step deep)
  for (let i = 0; i < n; i++) if (owner[i] >= 0) { const v = Math.sqrt(Math.abs(lift[i]) / range); height[i * 4] = Math.round(127.5 + 127.5 * (lift[i] < 0 ? -v : v)); }
  // Spread each chart's edge outward into the gutter, a texel a pass.
  const maps = [colour, normal, orm, height];
  let have = new Uint8Array(n);
  for (let i = 0; i < n; i++) have[i] = owner[i] >= 0 ? 1 : 0;
  for (let pass = 0; pass < gutter + 1; pass++) {
    const next = have.slice();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (have[i]) continue;
      let k = 0;
      const from = [0, 0, 0, 0];
      if (x > 0 && have[i - 1]) from[k++] = i - 1;
      if (x < S - 1 && have[i + 1]) from[k++] = i + 1;
      if (y > 0 && have[i - S]) from[k++] = i - S;
      if (y < S - 1 && have[i + S]) from[k++] = i + S;
      if (!k) continue;
      for (const m of maps) for (let c = 0; c < 4; c++) { let s = 0; for (let j = 0; j < k; j++) s += m[from[j] * 4 + c]; m[i * 4 + c] = Math.round(s / k); }
      next[i] = 1;
    }
    have = next;
  }
  // What is left is never sampled directly, but a hard edge beside every chart would cost the file dearly and show
  // in the small copies of the map: it is filled from coarser and coarser averages of what is covered ("pull-push":
  // S. J. Gortler, R. Grzeszczuk, R. Szeliski and M. F. Cohen, "The lumigraph", SIGGRAPH 1996).
  for (const m of maps) {
    const sums: Float32Array[] = [], counts: Float32Array[] = [];
    let s = S, sum = new Float32Array(n * 4), cnt = new Float32Array(n);
    for (let i = 0; i < n; i++) if (have[i]) { cnt[i] = 1; for (let c = 0; c < 4; c++) sum[i * 4 + c] = m[i * 4 + c]; }
    sums.push(sum); counts.push(cnt);
    while (s > 1) {
      const h = s >> 1, ns = new Float32Array(h * h * 4), nc = new Float32Array(h * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let k = 0; k < 4; k++) {
        const j = (y * 2 + (k >> 1)) * s + x * 2 + (k & 1);
        if (!cnt[j]) continue;
        nc[y * h + x] += cnt[j];
        for (let c = 0; c < 4; c++) ns[(y * h + x) * 4 + c] += sum[j * 4 + c];
      }
      sums.push(ns); counts.push(nc);
      sum = ns; cnt = nc; s = h;
    }
    // (down again: an empty texel takes its parent's average)
    for (let l = sums.length - 2; l >= 0; l--) {
      const side = S >> l, up = sums[l + 1], upc = counts[l + 1], here = sums[l], herec = counts[l];
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const i = y * side + x, j = (y >> 1) * (side >> 1) + (x >> 1);
        if (herec[i] || !upc[j]) continue;
        herec[i] = 1;
        for (let c = 0; c < 4; c++) here[i * 4 + c] = up[j * 4 + c] / upc[j];
      }
    }
    for (let i = 0; i < n; i++) if (!have[i] && counts[0][i]) for (let c = 0; c < 4; c++) m[i * 4 + c] = Math.round(sums[0][i * 4 + c] / counts[0][i]);
  }
  // (a filled texel's direction is an average of its neighbours': brought back to unit length)
  for (let i = 0; i < n; i++) if (owner[i] < 0) {
    const x = normal[i * 4] - 127.5, y = normal[i * 4 + 1] - 127.5, z = normal[i * 4 + 2] - 127.5, l = hyp(x, y, z) || 1;
    normal[i * 4] = Math.round(127.5 + (127.5 * x) / l); normal[i * 4 + 1] = Math.round(127.5 + (127.5 * y) / l); normal[i * 4 + 2] = Math.round(127.5 + (127.5 * z) / l);
  }
  return { size: S, colour, normal, orm, height, heightRange: range, cover: covered / n, overlap: covered ? overlaps / covered : 0 };
}
