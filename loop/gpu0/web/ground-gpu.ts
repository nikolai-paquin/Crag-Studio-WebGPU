// M0 trial P2 (throwaway): the stone ground's material (packages/three/src/ground.ts, createGroundMaterial) written
// as nodes for WebGPU instead of GLSL spliced into three's shader. The same steps in the same order: patches that
// never repeat (Heitz and Neyret 2018; Mikkelsen 2022), depth by walking the eye's ray down through the height
// (Kaneko and others 2001; Tatarchuk 2006), the higher stone winning where patches meet, a broad change of tone, a
// wet band. The papers are cited in full in the real file.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, Break, uv, texture, float, vec2, vec3, vec4, floor, fract, sin, dot, mix, smoothstep, normalize, length, max, pow, select, dFdx, dFdy, cameraPosition, positionWorld, normalWorldGeometry, normalMap } from 'three/tsl';
import type { Ground } from '@crag/core';
import type { GroundMaterialOptions } from '../../../packages/three/src/ground';

export function createGroundMaterialGPU(ground: Ground, options: GroundMaterialOptions = {}) {
  const tex = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, ground.size, ground.size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = options.anisotropy ?? 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
    return t;
  };
  const map = tex(ground.colour, true), normalTex = tex(ground.normal, false), orm = tex(ground.orm, false), heightMap = tex(ground.height, false);
  const relief = options.relief ?? 1.3, vary = options.vary ?? 0.5, depth = options.depth ?? 0.7, far = options.depthFar ?? 35;
  const lift = (depth * ground.heightRange) / ground.span, patches = options.patches ?? 1.3;
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  type N = any;
  const hash = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
  const thrown = (c: N): N => vec2(hash(c), hash(c.add(vec2(37.2, 91.7))));
  const noise = (p: N): N => { const i = floor(p), f0 = fract(p), f = f0.mul(f0).mul(float(3).sub(f0.mul(2))); return mix(mix(hash(i), hash(i.add(vec2(1, 0))), f.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x), f.y); };
  const U: N = uv(), gx: N = dFdx(U), gy: N = dFdy(U);
  const read = (t: THREE.Texture, at: N): N => (texture(t, at) as N).grad(gx, gy);
  // The triangle a place lies in, and its three weights.
  const sheared: N = vec2(U.x.sub(U.y.mul(0.57735027)), U.y.mul(1.15470054)).mul(1 / patches);
  const cell: N = floor(sheared), f: N = sheared.sub(cell), third: N = float(1).sub(f.x).sub(f.y), upper: N = third.greaterThan(0);
  const c1 = select(upper, cell, cell.add(vec2(1, 1))), c2 = select(upper, cell.add(vec2(0, 1)), cell.add(vec2(1, 0))), c3 = select(upper, cell.add(vec2(1, 0)), cell.add(vec2(0, 1)));
  const w: N = select(upper, vec3(third, f.y, f.x), vec3(third.negate(), f.y.oneMinus(), f.x.oneMinus()));
  const snap = (o: N): N => (ground.pitch > 0 ? vec2(floor(o.x.div(ground.pitch)).mul(ground.pitch), o.y) : o);
  const o1 = snap(thrown(c1)), o2 = snap(thrown(c2)), o3 = snap(thrown(c3));
  const place: N = positionWorld;
  // Depth: only near the eye.
  const shift: N = depth > 0 ? Fn(() => {
    const out = vec2(0).toVar(), ex = gx.toVar(), ey = gy.toVar();
    const height = (at: N): N => (texture(heightMap, at) as N).grad(ex, ey).r;
    const toEye0 = cameraPosition.sub(place), away = length(toEye0), toEye = toEye0.div(away);
    const near = float(1).sub(smoothstep(0.6 * far, far, away));
    const up = normalize(normalWorldGeometry), steep = dot(toEye, up), along = toEye.sub(up.mul(steep));
    const mine = U.add(select(w.x.greaterThanEqual(w.y).and(w.x.greaterThanEqual(w.z)), o1, select(w.y.greaterThanEqual(w.z), o2, o3))).toVar();
    If(near.greaterThan(0).and(steep.greaterThan(0.02)), () => {
      const whole = along.xz.div(max(steep, 0.5)).mul(lift).mul(near).toVar();
      const dl = float(1).div(mix(56, 20, steep)).toVar(), level = float(1).toVar(), stride = whole.mul(dl).toVar(), at = mine.add(whole.mul(0.5)).toVar();
      const h = height(at).toVar();
      Loop(56, () => { If(level.lessThanEqual(h), () => { Break(); }); at.subAssign(stride); level.subAssign(dl); h.assign(height(at)); });
      const back = stride.mul(0.5).toVar(), part = dl.mul(0.5).toVar();
      Loop(6, () => { If(level.lessThanEqual(h), () => { at.addAssign(back); level.addAssign(part); }).Else(() => { at.subAssign(back); level.subAssign(part); }); h.assign(height(at)); back.mulAssign(0.5); part.mulAssign(0.5); });
      out.assign(at.sub(mine));
    });
    return out;
  })() : vec2(0);
  const u1 = U.add(o1).add(shift), u2 = U.add(o2).add(shift), u3 = U.add(o3).add(shift);
  // The higher stone wins.
  const high: N = vec3(read(heightMap, u1).r, read(heightMap, u2).r, read(heightMap, u3).r);
  const say0: N = w.mul(w).mul(w).mul(pow(high.add(0.08), vec3(6))), say: N = say0.div(say0.x.add(say0.y).add(say0.z));
  const blend = (t: THREE.Texture): N => read(t, u1).mul(say.x).add(read(t, u2).mul(say.y)).add(read(t, u3).mul(say.z));
  const colour = blend(map), data = blend(orm), normalT: N = normalize(blend(normalTex).xyz.mul(2).sub(1));
  let rgb: N = colour.rgb.mul(float(1).add(float(vary * 0.35).mul(noise(place.xz.div(23)).add(noise(place.xz.div(5.3)).mul(0.5)).sub(0.75))));
  let rough: N = data.g;
  if (options.wetBelow !== undefined) {
    const wet = float(1).sub(smoothstep(options.wetBelow, options.wetBelow + (options.wetBand ?? 0.5), place.y.add(noise(place.xz.div(1.7)).mul(0.12))));
    rgb = rgb.mul(float(1).sub(wet.mul(0.45))); rough = mix(rough, 0.22, wet.mul(0.85));
  }
  material.colorNode = vec4(rgb, 1);
  material.roughnessNode = rough;
  material.normalNode = normalMap(normalT.mul(0.5).add(0.5), vec2(relief, relief));
  material.aoNode = data.r.sub(1).mul(1.25).add(1);
  return { material, span: ground.span, dispose() { map.dispose(); normalTex.dispose(); orm.dispose(); heightMap.dispose(); material.dispose(); } };
}
