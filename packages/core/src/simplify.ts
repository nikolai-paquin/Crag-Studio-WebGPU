// Levels of detail: a closed mesh reduced to a set number of triangles by collapsing edges, cheapest first.
//
// M. Garland and P. S. Heckbert, "Surface simplification using quadric error metrics" (SIGGRAPH 1997): every vertex
// carries a quadric, the sum of the squared distances to the planes of the triangles that met there; collapsing an
// edge to a point costs that point's distance by both ends' quadrics, and the point is put where the cost is least.
// Planes are weighted by triangle area. Rock suits the measure: a flat face costs nothing to thin out, an edge
// between two faces costs nothing to slide along, and a corner is dear, so corners and edges are what is kept.
//
// A collapse is refused if it would stop the mesh being a closed surface (the two ends must share exactly the two
// vertices opposite the edge: the "link condition" of T. K. Dey, H. Edelsbrunner, S. Guha and D. V. Nekhayev,
// "Topology preserving edge contraction", 1999) or would turn a triangle over.
//
// Left to itself a collapse's point may lie outside the mesh's box (the point of least cost for a spike is beyond
// its tip, where its sides would meet) and a spike may as well be worn short. Rounded stones need the first: it is
// what keeps their volume as the triangles run out. So the box is held only when asked (`hold`, by build.ts for a
// level that would otherwise move its box too far): at 1 a collapse's point is brought back inside the box; at 2,
// besides, the six vertices that reach farthest along each axis are never moved (an edge at one of them collapses
// on to it, an edge between two of them is left), so the result has exactly the box of the mesh it was made from.
import { hyp } from './kit';
import type { Solid } from './contour';

/** The mesh with about `target` triangles (never more than it has, never fewer than 4). Closed in, closed out.
 * `hold`: 0 as it comes, 1 never outside its box, 2 its box exactly. */
export function simplify(mesh: Solid, target: number, hold: 0 | 1 | 2 = 0): Solid {
  const pin = hold === 2;
  const nv = mesh.positions.length / 3, nt = mesh.indices.length / 3;
  const P = Float64Array.from(mesh.positions), T = Int32Array.from(mesh.indices);
  const alive = new Uint8Array(nt).fill(1), dead = new Uint8Array(nv), version = new Int32Array(nv);
  const tris: number[][] = Array.from({ length: nv }, () => []);
  const Q = new Float64Array(nv * 10);
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    tris[a].push(t); tris[b].push(t); tris[c].push(t);
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = hyp(x, y, z);
    if (l < 1e-300) continue;
    x /= l; y /= l; z /= l;
    const d = -(x * P[a * 3] + y * P[a * 3 + 1] + z * P[a * 3 + 2]), k = [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d];
    for (const v of [a, b, c]) for (let i = 0; i < 10; i++) Q[v * 10 + i] += k[i] * l * 0.5;
  }
  // (the farthest vertex each way along each axis; of equals, the first)
  const pinned = new Uint8Array(nv), box = [0, 0, 0, 0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    let lo = 0, hi = 0;
    for (let v = 1; v < nv; v++) { if (P[v * 3 + axis] < P[lo * 3 + axis]) lo = v; if (P[v * 3 + axis] > P[hi * 3 + axis]) hi = v; }
    if (nv && pin) pinned[lo] = pinned[hi] = 1;
    if (nv) { box[axis] = P[lo * 3 + axis]; box[axis + 3] = P[hi * 3 + axis]; }
  }
  const q = new Float64Array(10), best = [0, 0, 0];
  const err = (x: number, y: number, z: number) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  /** The cost of collapsing a-b and (in `best`) where to. */
  const cost = (a: number, b: number): number => {
    for (let i = 0; i < 10; i++) q[i] = Q[a * 10 + i] + Q[b * 10 + i];
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const len2 = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
    // (an edge at a pinned vertex collapses on to it, at what that costs, so that it waits its proper turn; an edge
    // between two pinned vertices is never collapsed)
    if (pinned[a] || pinned[b]) {
      if (pinned[a] && pinned[b]) return Infinity;
      const k = pinned[a] ? a : b; best[0] = P[k * 3]; best[1] = P[k * 3 + 1]; best[2] = P[k * 3 + 2];
      return Math.max(0, err(best[0], best[1], best[2])) + 1e-9 * len2;
    }
    const c00 = q[4] * q[7] - q[5] * q[5], c01 = q[2] * q[5] - q[1] * q[7], c02 = q[1] * q[5] - q[2] * q[4];
    const det = q[0] * c00 + q[1] * c01 + q[2] * c02, size = Math.abs(q[0]) + Math.abs(q[4]) + Math.abs(q[7]);
    let e = Infinity;
    if (Math.abs(det) > 1e-9 * size * size * size) {
      const x = -(c00 * q[3] + c01 * q[6] + c02 * q[8]) / det;
      const y = -(c01 * q[3] + (q[0] * q[7] - q[2] * q[2]) * q[6] + (q[1] * q[2] - q[0] * q[5]) * q[8]) / det;
      const z = -(c02 * q[3] + (q[1] * q[2] - q[0] * q[5]) * q[6] + (q[0] * q[4] - q[1] * q[1]) * q[8]) / det;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
      // (a best point far from the edge is the sum of nearly parallel planes: not to be trusted)
      if ((x - mx) ** 2 + (y - my) ** 2 + (z - mz) ** 2 <= 4 * len2) { e = err(x, y, z); best[0] = x; best[1] = y; best[2] = z; }
    }
    if (e === Infinity) {
      const ea = err(ax, ay, az), eb = err(bx, by, bz), em = err((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      if (em <= ea && em <= eb) { e = em; best[0] = (ax + bx) / 2; best[1] = (ay + by) / 2; best[2] = (az + bz) / 2; }
      else if (ea <= eb) { e = ea; best[0] = ax; best[1] = ay; best[2] = az; } else { e = eb; best[0] = bx; best[1] = by; best[2] = bz; }
    }
    // (the point of least cost for a spike lies beyond its tip, where its sides would meet: a point outside the
    // mesh's box is brought back to the box, so that no level is larger than the mesh it was cut from)
    let out = false;
    if (hold) for (let k = 0; k < 3; k++) { if (best[k] < box[k]) { best[k] = box[k]; out = true; } else if (best[k] > box[k + 3]) { best[k] = box[k + 3]; out = true; } }
    if (out) e = err(best[0], best[1], best[2]);
    // (among collapses that cost nothing, as on a flat face, the shortest edge goes first)
    return Math.max(0, e) + 1e-9 * len2;
  };

  // A heap of candidate collapses, least cost first (ties by the vertices' numbers, so the order is always the same).
  const hc: number[] = [], ha: number[] = [], hb: number[] = [], hva: number[] = [], hvb: number[] = [];
  const less = (i: number, j: number) => hc[i] < hc[j] || (hc[i] === hc[j] && (ha[i] < ha[j] || (ha[i] === ha[j] && hb[i] < hb[j])));
  const swap = (i: number, j: number) => {
    let t = hc[i]; hc[i] = hc[j]; hc[j] = t; t = ha[i]; ha[i] = ha[j]; ha[j] = t; t = hb[i]; hb[i] = hb[j]; hb[j] = t;
    t = hva[i]; hva[i] = hva[j]; hva[j] = t; t = hvb[i]; hvb[i] = hvb[j]; hvb[j] = t;
  };
  const push = (a: number, b: number) => {
    if (a > b) { const t = a; a = b; b = t; }
    let i = hc.length;
    hc.push(cost(a, b)); ha.push(a); hb.push(b); hva.push(version[a]); hvb.push(version[b]);
    while (i > 0) { const p = (i - 1) >> 1; if (!less(i, p)) break; swap(i, p); i = p; }
  };
  const pop = () => {
    const n = hc.length - 1;
    swap(0, n);
    const out = [hc.pop()!, ha.pop()!, hb.pop()!, hva.pop()!, hvb.pop()!];
    for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < n && less(l, m)) m = l; if (r < n && less(r, m)) m = r; if (m === i) break; swap(i, m); i = m; }
    return out;
  };
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) { const a = T[t * 3 + c], b = T[t * 3 + (c + 1) % 3]; if (a < b) push(a, b); }

  const markA = new Int32Array(nv), markB = new Int32Array(nv);
  let stamp = 0, left = nt;
  /** Whether triangle t, with vertex `from` moved to (x, y, z), would turn over or vanish. */
  const flips = (t: number, from: number, x: number, y: number, z: number) => {
    const n = [0, 0, 0, 0, 0, 0];
    for (let pass = 0; pass < 2; pass++) {
      const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let c = 0; c < 3; c++) { const v = T[t * 3 + c], moved = pass === 1 && v === from; p[c * 3] = moved ? x : P[v * 3]; p[c * 3 + 1] = moved ? y : P[v * 3 + 1]; p[c * 3 + 2] = moved ? z : P[v * 3 + 2]; }
      const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
      n[pass * 3] = uy * vz - uz * vy; n[pass * 3 + 1] = uz * vx - ux * vz; n[pass * 3 + 2] = ux * vy - uy * vx;
    }
    const l0 = hyp(n[0], n[1], n[2]), l1 = hyp(n[3], n[4], n[5]);
    // (and a sliver of under a hundredth of a square millimetre counts as vanished: written as 32-bit floats it may
    // have no area at all, and the mesh is then not a closed solid by check.ts's count)
    return l1 < 1e-12 * (1 + l0) || l1 < 2e-8 || n[0] * n[3] + n[1] * n[4] + n[2] * n[5] < 0.2 * l0 * l1;
  };
  while (left > Math.max(4, target) && hc.length) {
    const [, a, b, va, vb] = pop();
    if (dead[a] || dead[b] || version[a] !== va || version[b] !== vb) continue;
    if (cost(a, b) === Infinity) continue;
    const x = best[0], y = best[1], z = best[2];
    // The two ends may share only the two vertices opposite the edge.
    stamp++;
    for (const t of tris[a]) for (let c = 0; c < 3; c++) markA[T[t * 3 + c]] = stamp;
    let shared = 0, both = 0;
    for (const t of tris[b]) {
      let hasA = false;
      for (let c = 0; c < 3; c++) { const v = T[t * 3 + c]; if (v === a) hasA = true; else if (v !== b && markA[v] === stamp && markB[v] !== stamp) { markB[v] = stamp; shared++; } }
      if (hasA) both++;
    }
    if (shared !== 2 || both !== 2) continue;
    let bad = false;
    for (const t of tris[a]) if (T[t * 3] !== b && T[t * 3 + 1] !== b && T[t * 3 + 2] !== b && flips(t, a, x, y, z)) { bad = true; break; }
    if (!bad) for (const t of tris[b]) if (T[t * 3] !== a && T[t * 3 + 1] !== a && T[t * 3 + 2] !== a && flips(t, b, x, y, z)) { bad = true; break; }
    if (bad) continue;
    // Collapse b into a.
    P[a * 3] = x; P[a * 3 + 1] = y; P[a * 3 + 2] = z;
    if (pinned[b]) pinned[a] = 1;
    for (let i = 0; i < 10; i++) Q[a * 10 + i] += Q[b * 10 + i];
    for (const t of tris[b]) {
      if (T[t * 3] === a || T[t * 3 + 1] === a || T[t * 3 + 2] === a) { alive[t] = 0; left--; continue; }
      for (let c = 0; c < 3; c++) if (T[t * 3 + c] === b) T[t * 3 + c] = a;
      tris[a].push(t);
    }
    tris[a] = tris[a].filter((t) => alive[t]);
    // (the two opposite vertices each lost a triangle too)
    for (const t of tris[b]) if (!alive[t]) for (let c = 0; c < 3; c++) { const v = T[t * 3 + c]; if (v !== a && v !== b) tris[v] = tris[v].filter((u) => alive[u]); }
    tris[b] = [];
    dead[b] = 1;
    version[a]++;
    // (every edge at a has a new cost; no other edge's cost has changed)
    stamp++;
    for (const t of tris[a]) for (let c = 0; c < 3; c++) {
      const v = T[t * 3 + c];
      if (v === a || markA[v] === stamp) continue;
      markA[v] = stamp;
      push(a, v);
    }
  }

  const remap = new Int32Array(nv).fill(-1), pos: number[] = [], idx: number[] = [];
  for (let t = 0; t < nt; t++) if (alive[t]) for (let c = 0; c < 3; c++) {
    const v = T[t * 3 + c];
    if (remap[v] < 0) { remap[v] = pos.length / 3; pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
    idx.push(remap[v]);
  }
  return { positions: Float64Array.from(pos), indices: Uint32Array.from(idx) };
}
