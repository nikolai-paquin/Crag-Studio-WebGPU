// Detail close to the eye, worked out as a rock is drawn, from maps that were baked or made beforehand (allowed for
// rock near the eye by the owner on 2026-12-01; everything further off is still only its baked maps):
//
//   relief  the rock's own baked height picture gives its cracks and joints depth: the place each picture is read is
//           shifted along the line of sight until that line meets the height (parallax occlusion mapping: T. Kaneko
//           et al., "Detailed shape representation with parallax mapping", ICAT 2001; N. Tatarchuk, "Dynamic parallax
//           occlusion mapping with approximate soft shadows", I3D 2006). The outline does not change.
//   grain   a small tiling picture of rough stone (core's grain()) laid from three sides, finer than a texel of the
//           rock's maps: it roughens the lit direction (M. Mikkelsen, "Bump mapping unparametrized surfaces on the
//           GPU", Journal of Graphics Tools, 2010) and mottles the colour a little.
//
// Both come in only where a pixel is about as small as a texel of the maps or smaller, and cost nothing beyond a
// comparison elsewhere. How far a metre moves a texture coordinate is taken from the triangle being drawn (after
// C. Schüler, "Normal mapping without precomputed tangents", ShaderX5, 2006), so no chart's turn or scale, and no
// scale a piece is stood at, needs to be known.
import * as THREE from 'three/webgpu';
import { abs, Break, cameraPosition, cross, dFdx, dFdy, dot, float, Fn, If, length, Loop, max, mix, normalGeometry, normalize, normalMap, normalWorldGeometry, positionGeometry, tangentWorld, bitangentWorld, positionView, positionWorld, reference, sign, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { grain } from '@crag/core';
import { base, lay, type N } from './layers';

/** What close-up detail needs to know of one level. */
export interface CloseUp {
  /** The level's height picture (red: height about the level's surface, 128 on it) and what 0 and 255 stand for, metres. */
  height: THREE.Texture; heightRange: number;
  /** The level's other pictures, read again where the relief says. */
  colour: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture;
  /** The side of those pictures, pixels, and how many metres of rock a texel covers. */
  size: number; texel: number;
}
export interface DetailOptions {
  /** How strong the relief is, 0 (none) to 1 (the height as baked; the default). */
  relief?: number;
  /** How strong the grain is, 0 (none) to 1 (the default). */
  grain?: number;
}

const done = new WeakSet<THREE.Material>();
let grainPicture: THREE.DataTexture | null = null, grainSlope = 64;
/** The one grain picture every rock on the page shares. */
function grainTexture(): THREE.DataTexture {
  if (!grainPicture) {
    const g = grain(0x6a09e667, 256), t = new THREE.DataTexture(g.data, g.size, g.size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
    grainPicture = t; grainSlope = g.slope;
  }
  return grainPicture;
}

/** Metres of rock under one texel of a level's maps: from the mesh's own area and the area its charts cover. */
export function texelOf(positions: ArrayLike<number>, uvs: ArrayLike<number>, indices: ArrayLike<number>, size: number): number {
  let solid = 0, flat = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    const ux = positions[b * 3] - positions[a * 3], uy = positions[b * 3 + 1] - positions[a * 3 + 1], uz = positions[b * 3 + 2] - positions[a * 3 + 2];
    const vx = positions[c * 3] - positions[a * 3], vy = positions[c * 3 + 1] - positions[a * 3 + 1], vz = positions[c * 3 + 2] - positions[a * 3 + 2];
    solid += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    flat += Math.abs((uvs[b * 2] - uvs[a * 2]) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - (uvs[c * 2] - uvs[a * 2]) * (uvs[b * 2 + 1] - uvs[a * 2 + 1]));
  }
  return flat > 0 && solid > 0 ? Math.sqrt(solid / flat) / size : 0.01;
}

/** Gives a level's lit material its close-up detail. Does nothing a second time, and nothing to clear ice (light
 * going through it is worked out from the plain surface). */
export function closeUp(material: THREE.MeshStandardNodeMaterial, of: CloseUp, options: DetailOptions = {}): void {
  if ((material as THREE.MeshPhysicalNodeMaterial).isMeshPhysicalNodeMaterial || done.has(material)) return;
  const reliefBy = Math.min(1, Math.max(0, options.relief ?? 1)), grainBy = Math.min(1, Math.max(0, options.grain ?? 1));
  if (reliefBy <= 0 && grainBy <= 0) return;
  done.add(material);
  const at0: N = uv(), gx: N = dFdx(at0), gy: N = dFdy(at0), place: N = positionWorld;
  // (how many texels of the maps one pixel covers: under about one, the maps have run out)
  const coarse: N = max(length(gx), length(gy)).mul(of.size);
  const reliefNear: N = float(1).sub(smoothstep(1.5, 4, coarse)).mul(reliefBy), grainNear: N = float(1).sub(smoothstep(0.6, 1.8, coarse)).mul(grainBy);
  // (the height is marched over four texels' worth of metres either side of the surface, or its whole range if that
  // is less: deeper than that is the mesh's business, and the move stays a few texels, inside its chart. A height
  // is read as a share of that, from -1 to 1; the picture holds its signed square root)
  const deep = Math.min(of.heightRange, 4 * of.texel), over = of.heightRange / deep;
  const height = (at: N): N => { const v: N = (texture(of.height, at) as N).grad(gx, gy).r.mul(2).sub(1); return v.mul(abs(v)).mul(over).clamp(-1, 1); };

  // (where the pictures are read: the texture coordinate, moved to where the line of sight meets the height)
  const at: N = reliefBy <= 0 ? at0 : Fn(() => {
    const out = vec2(at0).toVar();
    If(reliefNear.greaterThan(0.001), () => {
      const toEye: N = normalize(cameraPosition.sub(place)), up: N = normalize(normalWorldGeometry), steep: N = max(dot(toEye, up), 0.35);
      // (the eye's direction laid flat on the surface, a metre of it for each metre of height the line of sight climbs)
      const along: N = toEye.sub(up.mul(dot(toEye, up))).div(steep);
      // (that metre as a move in texture coordinates: along the mesh's own tangent and bitangent, which run smoothly
      // over a chart where a triangle's own edges would give each triangle its own answer, by the texture
      // coordinates a metre covers, less for a piece stood larger than it was built. The pictures' second coordinate
      // runs against three's bitangent: checked against the answer from each triangle's own edges, loop/gpu2)
      const grown: N = length(dFdx(place) as N).div(max(length(dFdx(positionGeometry) as N), 1e-12));
      const perMetre: N = vec2(dot(along, normalize(tangentWorld as N)), dot(along, normalize(bitangentWorld as N)).negate()).div(grown.mul(of.texel * of.size));
      // (the move from the surface to the highest height marched)
      const whole: N = perMetre.mul(deep).mul(reliefNear).toVar();
      // (down the line of sight from the highest height, twelve steps, then four halvings about the crossing)
      const dl = float(2 / 12).toVar(), level = float(1).toVar(), stride = whole.mul(1 / 12).toVar(), p = at0.add(whole).toVar(), h = height(p).toVar();
      Loop(12, () => { If(level.lessThanEqual(h), () => { Break(); }); p.subAssign(stride.mul(2)); level.subAssign(dl); h.assign(height(p)); });
      const back = stride.toVar(), part = dl.mul(0.5).toVar();
      Loop(4, () => { If(level.lessThanEqual(h), () => { p.addAssign(back); level.addAssign(part); }).Else(() => { p.subAssign(back); level.subAssign(part); }); h.assign(height(p)); back.mulAssign(0.5); part.mulAssign(0.5); });
      out.assign(p);
    });
    return out;
  })().toVar();
  const read = (t: THREE.Texture): N => (texture(t, at) as N).grad(gx, gy);

  // (the grain where this pixel is, from the three sides, weighted by which way the surface faces; in the mesh's
  // own space, so that it stays on the rock wherever a copy is stood. x, y and z of the result: how fast the grain's
  // height climbs along the mesh's x, y and z, for each metre a metre of height; w: the height, 0 to 1)
  const tile = 24 * of.texel, picture = grainTexture(), climb = grainSlope * 0.008;
  const fine: N = grainBy <= 0 ? null : Fn(() => {
    const q: N = positionGeometry.div(tile), n: N = abs(normalGeometry), w: N = n.mul(n).mul(n).mul(n), share: N = w.div(w.x.add(w.y).add(w.z).add(1e-6));
    const a: N = texture(picture, q.zy), b: N = texture(picture, q.xz), c: N = texture(picture, q.xy);
    const lean = (t: N): N => t.gb.mul(2).sub(1).mul(climb);
    const la: N = lean(a).mul(share.x), lb: N = lean(b).mul(share.y), lc: N = lean(c).mul(share.z);
    return vec4(lb.x.add(lc.x), la.y.add(lc.y), la.x.add(lb.y), a.r.mul(share.x).add(b.r.mul(share.y)).add(c.r.mul(share.z)));
  })().toVar();

  if (reliefBy > 0) {
    const data: N = read(of.orm);
    base(material, { colour: () => vec4(read(of.colour).rgb.mul(reference('color', 'color', material) as N), 1), roughness: () => data.g.mul(reference('roughness', 'float', material) as N) });
    material.aoNode = data.r;
    material.metalnessNode = data.b.mul(reference('metalness', 'float', material) as N);
  }
  const mapped: N = normalMap(reliefBy > 0 ? read(of.normal) : (texture(of.normal, at0) as N));
  material.normalNode = grainBy <= 0 ? mapped : Fn(() => {
    const n = vec3(mapped).toVar();
    If(grainNear.greaterThan(0.001), () => {
      // (the grain stands a little under a hundredth of its tile high. Its climb is known along the mesh's axes, so
      // its climb from one pixel to the next is that along the step the mesh takes between them: smooth, where the
      // difference of two heights read a pixel apart would be blocky)
      const slope: N = fine.xyz.mul(grainNear), dx: N = dot(slope, dFdx(positionGeometry)), dy: N = dot(slope, dFdy(positionGeometry));
      const sx: N = dFdx(positionView), sy: N = dFdy(positionView), r1: N = cross(sy, n), r2: N = cross(n, sx), det: N = dot(sx, r1);
      n.assign(normalize(n.mul(abs(det)).sub(sign(det).mul(r1.mul(dx).add(r2.mul(dy))))));
    });
    return n;
  })();
  if (grainBy > 0) lay(material, 'crag-grain', { colour: (rgb: N) => rgb.mul(mix(float(1), fine.w.sub(0.56).mul(0.36).add(1), grainNear)) });
  else lay(material, 'crag-relief', {});
  material.needsUpdate = true;
}
