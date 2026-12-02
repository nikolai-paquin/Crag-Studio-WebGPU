// A rock as one glTF 2.0 binary file (Khronos Group, "glTF 2.0 Specification", 2017; ISO/IEC 12113:2022), written by
// hand: no three.js, no DOM. The writer's shape follows Foliage's glb.ts (same author, MIT).
//
// Layout: a root node named after the rock, with the recipe in its extras. Under it one node per piece, holding the
// piece's fullest level; its lower levels are further nodes listed by the MSFT_lod extension (Microsoft, 2017), with
// the screen coverage at which each takes over. A level is one mesh with positions, normals, tangents and texture
// coordinates, and one material with four pictures embedded as JPEG (or PNG on request):
//   base colour (sRGB); normal (tangent space, +Y up); occlusion, roughness and metalness packed in red, green and
//   blue as glTF expects; and, named in the material's extras, the height picture (red height about the level's
//   surface, as its signed square root, green the vein mask, blue the foot mask) with the height's range in metres.
// Each vertex is written as whole numbers (KHR_mesh_quantization; Khronos Group, 2020), half the bytes of floats:
// positions as 16-bit steps across the level's own box (the level's node carries the one scale and the shift that
// turn them back to metres: one scale for all three axes, so normals need no correcting), normals as 16-bit,
// tangents as 8-bit, texture coordinates as 16-bit steps across the picture. On a 16 m cliff piece a step is a
// quarter of a millimetre. `floats: true` writes plain 32-bit floats as before.
// A clear rock (ice, `surface.clear` above 0) has three more of the standard extensions on each material, and only
// then: KHR_materials_transmission (how much light goes through), KHR_materials_ior (1.31, ice's) and
// KHR_materials_volume (one thickness for the piece, half its least breadth, and the blue light turns going through).
import type { Level, Maps, Recipe, Rock } from '@crag/core';
import { encodeJPEG } from './jpeg';
import { encodePNG, rgbaToRgb } from './png';

import { gameFacts } from './kit';
export interface ExportOptions {
  /** Which levels to write, by number (default all the rock has). */
  levels?: number[];
  /** 'jpeg' (default) or 'png' (lossless, several times the size). */
  pictures?: 'jpeg' | 'png';
  /** JPEG quality, 1..100 (default 84; the normal picture is written 6 higher). */
  quality?: number;
  /** The most bytes the file may be. If it comes out larger its pictures are written again at a lower JPEG quality,
   * a step at a time down to 44, until it fits (or the lowest is reached). A recipe held to the budgets never needs
   * it; a shape put in another rock by dress() may, since the rock's surface was not made for that shape's size. */
  most?: number;
  /** Plain 32-bit floats for every vertex, in place of whole numbers (for a reader without KHR_mesh_quantization). */
  floats?: boolean;
}
export interface ExportResult { glb: Uint8Array; levels: { level: number; triangles: number; map: number }[]; pictures: number;
  /** The JPEG quality the pictures were written at (lower than asked for if `most` made it so). */
  quality: number }
/** The owner's file budgets, bytes, by size class (PLAN.md, section 5). */
export const GLB_BUDGET: Record<string, number> = { stone: 0.4 * 1048576, boulder: 1.3 * 1048576, block: 10.5 * 1048576, cliff: 10.5 * 1048576 };

const COVERAGE = [0.35, 0.14, 0.05, 0.012];
// (ice's index of refraction, and the colour white light becomes after so many metres of it, linear light: the same
// numbers the three.js adapter draws a clear rock with, packages/three/src/ice.ts)
const ICE = { ior: 1.31, attenuationColor: [0.35, 0.68, 0.9], attenuationDistance: 1 };
type Glass = Record<string, unknown>;
const glassOf = (clear: number, b: { min: number[]; max: number[] }): Glass | undefined => clear > 0 ? {
  KHR_materials_transmission: { transmissionFactor: Math.min(1, clear) },
  KHR_materials_ior: { ior: ICE.ior },
  KHR_materials_volume: { thicknessFactor: Math.max(0.05, 0.5 * Math.min(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])), attenuationDistance: ICE.attenuationDistance, attenuationColor: ICE.attenuationColor },
} : undefined;

/** The GLB file of a built rock (a full build, with maps). */
export async function exportGLB(rock: Rock, recipe: Recipe | null, options: ExportOptions = {}): Promise<ExportResult> {
  let quality = options.quality ?? 84, out = await write(rock, recipe, options);
  // (the first writing is the one every recipe's recorded bytes come from: it is kept whenever it fits)
  while (options.most && options.pictures !== 'png' && out.glb.length > options.most && quality > 44) { quality = Math.max(44, quality - 10); out = await write(rock, recipe, { ...options, quality }); }
  return out;
}
async function write(rock: Rock, recipe: Recipe | null, options: ExportOptions): Promise<ExportResult> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const views: Record<string, unknown>[] = [], accessors: Record<string, unknown>[] = [];
  const view = (bytes: Uint8Array, target?: number) => {
    const pad = (4 - (length % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); length += pad; }
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    chunks.push(bytes); length += bytes.byteLength;
    return views.length - 1;
  };
  const bytesOf = (a: Float32Array | Uint16Array | Uint32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const accessor = (a: Float32Array, type: string, width: number, bounds = false) => {
    const acc: Record<string, unknown> = { bufferView: view(bytesOf(a), 34962), componentType: 5126, count: a.length / width, type };
    if (bounds) {
      const min = new Array<number>(width).fill(Infinity), max = new Array<number>(width).fill(-Infinity);
      for (let i = 0; i < a.length; i++) { min[i % width] = Math.min(min[i % width], a[i]); max[i % width] = Math.max(max[i % width], a[i]); }
      acc.min = min; acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };
  // (whole numbers: `width` numbers a vertex, each `size` bytes, rows padded to four bytes as glTF asks; the numbers
  // are rounded to the nearest step, and the same on every machine)
  const whole = (a: Float32Array, type: string, width: number, size: 1 | 2, signed: boolean, scale = 1, shift?: number[]) => {
    const count = a.length / width, row = (width * size + 3) & ~3, bytes = new Uint8Array(count * row), dv = new DataView(bytes.buffer), top = size === 2 ? (signed ? 32767 : 65535) : 127;
    const min = new Array<number>(width).fill(Infinity), max = new Array<number>(width).fill(-Infinity);
    for (let i = 0; i < count; i++) for (let k = 0; k < width; k++) {
      const v = Math.max(signed ? -top : 0, Math.min(top, Math.round(((a[i * width + k] - (shift ? shift[k] : 0)) / scale) * top)));
      if (size === 2) { if (signed) dv.setInt16(i * row + k * 2, v, true); else dv.setUint16(i * row + k * 2, v, true); } else dv.setInt8(i * row + k, v);
      min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v);
    }
    const at = view(bytes, 34962);
    (views[at] as { byteStride?: number }).byteStride = row;
    accessors.push({ bufferView: at, componentType: size === 2 ? (signed ? 5122 : 5123) : 5120, normalized: true, count, type, ...(shift ? { min, max } : {}) });
    return accessors.length - 1;
  };
  const images: Record<string, unknown>[] = [], textures: Record<string, unknown>[] = [], materials: Record<string, unknown>[] = [];
  const meshes: Record<string, unknown>[] = [], nodes: Record<string, unknown>[] = [];
  const png = options.pictures === 'png', quality = options.quality ?? 84;
  const picture = async (name: string, rgba: Uint8Array, size: number, q: number) => {
    const bytes = png ? await encodePNG(rgbaToRgb(rgba), size, size, 3) : encodeJPEG(rgba, size, size, 4, q);
    images.push({ name, bufferView: view(bytes), mimeType: png ? 'image/png' : 'image/jpeg' });
    textures.push({ sampler: 0, source: images.length - 1 });
    return textures.length - 1;
  };
  const material = async (name: string, m: Maps, glass?: Glass) => {
    const colour = await picture(`${name}_colour`, m.colour, m.size, quality), normal = await picture(`${name}_normal`, m.normal, m.size, Math.min(100, quality + 6));
    const orm = await picture(`${name}_orm`, m.orm, m.size, quality), height = await picture(`${name}_height`, m.height, m.size, quality);
    materials.push({
      name, pbrMetallicRoughness: { baseColorTexture: { index: colour }, metallicRoughnessTexture: { index: orm }, roughnessFactor: 1, metallicFactor: 1 },
      normalTexture: { index: normal }, occlusionTexture: { index: orm },
      extras: { crag: { height: { index: height, channels: 'R height (v = R/127.5 - 1; metres = v*|v|*heightRange), G vein mask, B foot mask' }, heightRange: m.heightRange } },
      ...(glass ? { extensions: glass } : {}),
    });
    return materials.length - 1;
  };
  const mesh = async (name: string, l: Level, glass?: Glass) => {
    if (!l.maps) throw new Error('Only a full build (with maps) can be exported.');
    const count = l.positions.length / 3, index = count < 65536 ? Uint16Array.from(l.indices) : l.indices;
    accessors.push({ bufferView: view(bytesOf(index), 34963), componentType: count < 65536 ? 5123 : 5125, count: index.length, type: 'SCALAR' });
    const indices = accessors.length - 1;
    // (whole numbers unless floats were asked for, or the texture coordinates leave the picture, which no built rock's do)
    let inside = !options.floats;
    for (let i = 0; inside && i < l.uvs.length; i++) inside = l.uvs[i] >= 0 && l.uvs[i] <= 1;
    let attributes: Record<string, number>, placed: { translation: number[]; scale: number[] } | undefined;
    if (inside) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < l.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], l.positions[i]); hi[i % 3] = Math.max(hi[i % 3], l.positions[i]); }
      // (the middle and the half-breadth as 32-bit floats, so that what is written in the file is what was divided by)
      const mid = lo.map((v, k) => Math.fround((v + hi[k]) / 2)), half = Math.fround(Math.max(1e-6, ...mid.map((m, k) => Math.max(hi[k] - m, m - lo[k]))));
      attributes = { POSITION: whole(l.positions, 'VEC3', 3, 2, true, half, mid), NORMAL: whole(l.normals, 'VEC3', 3, 2, true), TANGENT: whole(l.tangents, 'VEC4', 4, 1, true), TEXCOORD_0: whole(l.uvs, 'VEC2', 2, 2, false) };
      placed = { translation: mid, scale: [half, half, half] }; packed = true;
    } else attributes = { POSITION: accessor(l.positions, 'VEC3', 3, true), NORMAL: accessor(l.normals, 'VEC3', 3), TANGENT: accessor(l.tangents, 'VEC4', 4), TEXCOORD_0: accessor(l.uvs, 'VEC2', 2) };
    meshes.push({ name, primitives: [{ attributes, indices, material: await material(name, l.maps, glass) }] });
    return { mesh: meshes.length - 1, ...(placed ?? {}) };
  };
  let packed = false;
  const clear = rock.clear ?? 0;
  const root: Record<string, unknown> = { name: rock.id, children: [] as number[], extras: { generator: 'crag', kind: rock.kind, ...(clear > 0 ? { clear } : {}), ...(recipe ? { recipe } : {}) } };
  nodes.push(root);
  const written: ExportResult['levels'] = [];
  for (const piece of rock.pieces) {
    const want = (options.levels ?? piece.levels.map((_, i) => i)).filter((i) => i >= 0 && i < piece.levels.length);
    if (!want.length) throw new Error('No such level.');
    const ids: number[] = [], glass = glassOf(clear, piece.bounds);
    for (const i of want) {
      const name = `${piece.name}_LOD${i}`;
      nodes.push({ name, ...(await mesh(name, piece.levels[i], glass)) });
      ids.push(nodes.length - 1);
      written.push({ level: i, triangles: piece.levels[i].triangles, map: piece.levels[i].maps!.size });
    }
    (root.children as number[]).push(ids[0]);
    if (ids.length > 1) Object.assign(nodes[ids[0]], { extensions: { MSFT_lod: { ids: ids.slice(1) } }, extras: { MSFT_screencoverage: want.map((i) => COVERAGE[i]) } });
    // (what a game wants besides the mesh: a shape to collide with and the piece's average colour; see kit.ts)
    const first = nodes[ids[0]] as { extras?: Record<string, unknown> };
    first.extras = { ...(first.extras ?? {}), crag: { ...gameFacts(piece), ...(piece.ports ? { ports: piece.ports } : {}) } };
  }
  const json = {
    asset: { version: '2.0', generator: 'crag' },
    ...(written.length > rock.pieces.length || clear > 0 || packed ? { extensionsUsed: [...(written.length > rock.pieces.length ? ['MSFT_lod'] : []), ...(clear > 0 ? ['KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume'] : []), ...(packed ? ['KHR_mesh_quantization'] : [])] } : {}),
    ...(packed ? { extensionsRequired: ['KHR_mesh_quantization'] } : {}),
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, materials, textures, images,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    accessors, bufferViews: views, buffers: [{ byteLength: length + ((4 - (length % 4)) % 4) }],
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  if (text.length % 4) { const padded = new Uint8Array(text.length + 4 - (text.length % 4)).fill(0x20); padded.set(text); text = padded; }
  const binLength = length + ((4 - (length % 4)) % 4), total = 12 + 8 + text.length + 8 + binLength;
  const glb = new Uint8Array(total), dv = new DataView(glb.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, text.length, true); dv.setUint32(16, 0x4e4f534a, true);
  glb.set(text, 20);
  let at = 20 + text.length;
  dv.setUint32(at, binLength, true); dv.setUint32(at + 4, 0x004e4942, true);
  at += 8;
  for (const c of chunks) { glb.set(c, at); at += c.byteLength; }
  return { glb, levels: written, pictures: images.length, quality: options.quality ?? 84 };
}

/** A GLB's JSON part and binary part, read back (for tests and the gate). */
export function readGLB(glb: Uint8Array): { json: Record<string, any>; bin: Uint8Array } {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2 || dv.getUint32(8, true) !== glb.byteLength) throw new Error('Not a glTF 2.0 binary file.');
  const jsonLength = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  const binAt = 20 + jsonLength;
  return { json, bin: glb.subarray(binAt + 8, binAt + 8 + dv.getUint32(binAt, true)) };
}
