// The foot blend: where a stood piece meets the land, the land's ground is faded onto the rock, so the piece reads
// as coming out of the ground and not as set down on it. Nothing is drawn in front of the rock and nothing is cut:
// only its colour and roughness change, in a band above the ground line.
//
// The ground line is the land's own, not the piece's: a piece stood on a slope is sunk by metres at its back, so
// where it meets the ground differs all round it. The land's height grid is handed to the shader as a picture and
// read at each fragment's place (between samples, as stand() reads it). The band's upper edge is broken up by a
// little lattice noise (K. Perlin, "An image synthesizer", SIGGRAPH 1985), so it is not a ruled line, and it reaches
// higher where the rock lies flatter, since dust and sand settle on ledges and not on walls.
import * as THREE from 'three/webgpu';
import { clamp, floor, fract, ivec2, mix, normalize, normalWorldGeometry, positionWorld, smoothstep, texture, textureLoad, uniform, vec3, vec4 } from 'three/tsl';
import { lay, type N } from './layers';

export interface FootOptions {
  /** The land's height grid, as in @crag/core's Land: sample (i, j) at index j * size + i, i east, j south, the
   * middle of the land at the origin; `extent` metres along each side. */
  height: Float32Array; size: number; extent: number;
  /** The ground's colour: one colour, or a picture of the land (RGBA bytes, sRGB, `size` by `size`, laid as the heights are). */
  colour: THREE.ColorRepresentation | Uint8Array;
  /** How far above the ground the blend reaches on an upright face, metres (default 0.5); on flatter rock up to three times that. */
  band?: number;
  /** How much of the ground's colour shows at the ground line itself, 0 to 1 (default 0.9). */
  strength?: number;
}

export interface Foot {
  /** Lays the blend on a piece's material, after anything already laid on it (layers.ts). */
  install(material: THREE.MeshStandardNodeMaterial): void;
  /** The matrix that takes world space to the land's own space: keep it up to date if the land is moved. */
  readonly toLand: THREE.Matrix4;
  dispose(): void;
}

const hash = (p0: N): N => { const p: N = fract(p0.mul(0.3183099).add(0.1)).mul(17); return fract(p.x.mul(p.y).mul(p.z).mul(p.x.add(p.y).add(p.z))); };
const noise = (p: N): N => {
  const i: N = floor(p), f: N = fract(p), u: N = f.mul(f).mul(f.mul(-2).add(3)), at = (x: number, y: number, z: number) => hash(i.add(vec3(x, y, z)));
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u.x), mix(at(0, 1, 0), at(1, 1, 0), u.x), u.y), mix(mix(at(0, 0, 1), at(1, 0, 1), u.x), mix(at(0, 1, 1), at(1, 1, 1), u.x), u.y), u.z);
};

/** A foot blend for the pieces stood on one land. Its pictures are shared by every material it is installed in. */
export function createFoot(o: FootOptions): Foot {
  const land = new THREE.DataTexture(o.height, o.size, o.size, THREE.RedFormat, THREE.FloatType);
  land.minFilter = land.magFilter = THREE.NearestFilter;
  land.needsUpdate = true;
  const picture = o.colour instanceof Uint8Array ? new THREE.DataTexture(o.colour, o.size, o.size, THREE.RGBAFormat) : null;
  if (picture) { picture.colorSpace = THREE.SRGBColorSpace; picture.minFilter = picture.magFilter = THREE.LinearFilter; picture.needsUpdate = true; }
  const toLand = new THREE.Matrix4(), band = o.band ?? 0.5, strength = o.strength ?? 0.9;
  // Each fragment's place in the land's own space (a copy's own place too, where many are drawn in one call), and
  // how far its face lies from upright there.
  const toLandNode: N = uniform(toLand), at: N = toLandNode.mul(vec4(positionWorld, 1)).xyz, up: N = normalize(toLandNode.mul(vec4(normalWorldGeometry, 0)).xyz).y;
  // (the ground under it: the four samples round the place, read one by one and mixed, as stand() reads them)
  const f: N = clamp(at.xz.div(o.extent).add(0.5).mul(o.size - 1), 0, o.size - 1.001), u: N = fract(f), i: N = ivec2(floor(f) as N);
  const sample = (x: number, y: number): N => (textureLoad(land, i.add(ivec2(x, y))) as N).r;
  const ground: N = mix(mix(sample(0, 0), sample(1, 0), u.x), mix(sample(0, 1), sample(1, 1), u.x), u.y), above: N = at.y.sub(ground);
  // (the band: wider on rock that lies flatter, its edge moved up and down by noise at two sizes)
  const wide: N = smoothstep(0.35, 0.9, up).mul(2).add(1).mul(band).mul(noise(at.mul(1.7)).mul(0.6).add(0.55).add(noise(at.mul(6.3)).mul(0.35)));
  const share: N = smoothstep(0, wide, above).oneMinus().mul(strength);
  const colour: N = picture ? (texture(picture, at.xz.div(o.extent).add(0.5)) as N).rgb : uniform(new THREE.Color(o.colour as THREE.ColorRepresentation));
  return {
    toLand,
    install(material) { lay(material, 'crag-foot', { colour: (rgb) => mix(rgb, colour, share), roughness: (rough) => mix(rough, 0.96, share) }); },
    dispose() { land.dispose(); picture?.dispose(); },
  };
}
