// A column field: the cheap form of columnar basalt, for long cliffs seen from far off and for the gaps between
// built pieces. Every column is the same six-sided prism, drawn as copies in one draw call, each stretched to a
// height of its own; the heights step down toward the front as a colonnade's do. It has no maps and no levels of
// detail: eighteen triangles a column, one flat colour a column, taken from the built basalt it stands beside (the
// average colour the exporter writes into each piece's file) so that the two read as one rock from a distance.
//
// The columns stand on a honeycomb (the regular limit of the cells in core's columns.ts; why basalt comes in
// six-sided columns is in L. Goehring, L. Mahadevan and S. W. Morris, "Nonequilibrium scale selection mechanism for
// columnar jointing", Proceedings of the National Academy of Sciences, 2009).
import * as THREE from 'three/webgpu';

export interface ColumnFieldOptions {
  /** How far back from the line the columns stand, metres (default 6). */
  depth?: number;
  /** How far behind the line the first columns stand, metres (default 0): raise it to keep clear of built pieces in front. */
  front?: number;
  /** A column's width across its flats, metres (default 0.9: wider than the built rock's, since it is seen from far). */
  width?: number;
  /** The height of the columns' tops above the ground at a place, metres: a number or a rule (default 8). */
  height?: number | ((x: number, z: number) => number);
  /** The ground's height at a place, metres (level ground at 0 if not given). */
  ground?: (x: number, z: number) => number;
  /** How far the columns go below the ground, metres (default 1). */
  bury?: number;
  /** How much lower the front columns end than the back, as a share of the height (default 0.45), and the size of
   * the steps the tops come in, metres (default 0.6). */
  fall?: number; step?: number;
  /** The colour, sRGB 0 to 255 (a loaded piece's `colour`), and how much one column differs from the next (default 0.18). */
  colour?: readonly [number, number, number]; vary?: number;
  /** Leave a place out (where a built piece stands, say). */
  skip?: (x: number, z: number) => boolean;
  seed?: number;
  /** The most columns to make (default 20,000). */
  most?: number;
}

export interface ColumnField { mesh: THREE.InstancedMesh; columns: number; triangles: number; dispose(): void }

const lot = (i: number, j: number, seed: number) => { let h = (Math.imul(i | 0, 0x8da6b343) ^ Math.imul(j | 0, 0xd8163841) ^ seed) | 0; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

/** One six-sided prism, a metre across its flats and a metre tall, standing on y = 0: sides and a top, no underside. */
function prism(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], R = 0.5 / Math.cos(Math.PI / 6), corner = (k: number) => [R * Math.cos((k * Math.PI) / 3), R * Math.sin((k * Math.PI) / 3)];
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corner(k), [bx, bz] = corner(k + 1), nx = Math.cos(((k + 0.5) * Math.PI) / 3), nz = Math.sin(((k + 0.5) * Math.PI) / 3);
    pos.push(ax, 0, az, ax, 1, az, bx, 1, bz, ax, 0, az, bx, 1, bz, bx, 0, bz);
    for (let v = 0; v < 6; v++) nor.push(nx, 0, nz);
    pos.push(0, 1, 0, bx, 1, bz, ax, 1, az);
    for (let v = 0; v < 3; v++) nor.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/**
 * Columns standing in a band behind a line. `points` are the line's corners (x east, z south) and the columns'
 * front looks to its `side` as the line is walked from its first point, as with core's standLine(): the band lies
 * on the other side of the line.
 */
export function createColumnField(points: readonly (readonly [number, number])[], side: 'left' | 'right', options: ColumnFieldOptions = {}): ColumnField {
  const depth = options.depth ?? 6, front = options.front ?? 0, w = options.width ?? 0.9, bury = options.bury ?? 1, fall = options.fall ?? 0.45, step = options.step ?? 0.6, vary = options.vary ?? 0.18, seed = options.seed ?? 1, most = options.most ?? 20000;
  const ground = options.ground ?? (() => 0), heightOf = typeof options.height === 'function' ? options.height : () => (options.height as number | undefined) ?? 8, sign = side === 'left' ? 1 : -1;
  const base = new THREE.Color().setRGB((options.colour?.[0] ?? 87) / 255, (options.colour?.[1] ?? 82) / 255, (options.colour?.[2] ?? 76) / 255, THREE.SRGBColorSpace);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  x0 -= depth + w; x1 += depth + w; z0 -= depth + w; z1 += depth + w;
  // How far behind the line a place is (negative in front of it), from the nearest stretch of the line.
  const behind = (x: number, z: number) => {
    let best = Infinity, out = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const ax = points[i][0], az = points[i][1], dx = points[i + 1][0] - ax, dz = points[i + 1][1] - az, len2 = dx * dx + dz * dz || 1, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
      const px = x - ax - dx * t, pz = z - az - dz * t, d = Math.hypot(px, pz);
      // (the faces look along (sign * dz, -sign * dx); a place is behind when it lies the other way)
      if (d < best) { best = d; out = -(px * sign * dz - pz * sign * dx) >= 0 ? d : -d; }
    }
    return out;
  };
  const rise = w * 0.8660254037844386, places: number[] = [];
  for (let j = Math.floor(z0 / rise); j * rise <= z1 && places.length / 5 < most; j++) for (let i = Math.floor(x0 / w) - 1; i * w <= x1 + w && places.length / 5 < most; i++) {
    const x = (i + 0.5 * (j & 1) + (lot(i, j, seed) - 0.5) * 0.12) * w, z = (j + (lot(i, j, seed ^ 0x51ed270b) - 0.5) * 0.12) * rise, back = behind(x, z);
    if (back < front || back > front + depth || options.skip?.(x, z)) continue;
    // (the tops: lower toward the front, in steps, with a column here and there broken off lower still)
    const g = ground(x, z), full = heightOf(x, z), share = 1 - fall * (1 - (back - front) / depth), broken = lot(i, j, seed ^ 0x2f8a6d15) < 0.12 ? 0.55 + 0.3 * lot(i, j, seed ^ 0x7c3b9e61) : 1;
    const top = Math.max(0.3, Math.round((full * share * broken + (lot(i, j, seed ^ 0x4cf5ad43) - 0.5) * 1.6 * step) / step) * step);
    places.push(x, g - bury, z, top + bury, 1 + vary * (lot(i, j, seed ^ 0x13198a2e) - 0.5) * 2);
  }
  const n = places.length / 5, geometry = prism(), material = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geometry, material, n), m = new THREE.Matrix4(), tint = new THREE.Color();
  mesh.name = 'column field';
  for (let k = 0; k < n; k++) {
    const o = k * 5;
    // (each column is a hair wider than its place, so no ground shows between two)
    m.makeScale(w * 1.02, places[o + 3], w * 1.02).setPosition(places[o], places[o + 1], places[o + 2]);
    mesh.setMatrixAt(k, m);
    mesh.setColorAt(k, tint.copy(base).multiplyScalar(places[o + 4]));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return { mesh, columns: n, triangles: n * 18, dispose() { geometry.dispose(); material.dispose(); mesh.dispose(); mesh.removeFromParent(); } };
}
