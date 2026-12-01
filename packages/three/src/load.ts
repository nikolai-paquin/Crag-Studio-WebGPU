// A rock read back from the GLB the `crag` command writes (@crag/export, docs/EXPORT.md), ready to draw: for each
// piece its levels of detail, each one geometry and one lit material with its baked maps. This is how a game ships
// built rock: built once, exported, and loaded; nothing is built when the game starts.
//
// The file is read here, by hand, not by three's loader: it is the tool's own writing (plain floats, pictures
// embedded as JPEG or PNG, each piece's lower levels listed by MSFT_lod), and reading only that keeps the adapter
// small and three's examples out of it. It takes the file's bytes; it fetches nothing itself.
import * as THREE from 'three/webgpu';
import { litMaterial, type Glass } from './ice';

/** One level of detail of a loaded piece. */
export interface LoadedLevel { geometry: THREE.BufferGeometry; material: THREE.MeshStandardNodeMaterial; triangles: number }
/** One piece of a loaded rock: its levels, fullest first, and its box in its own space, metres. */
export interface LoadedPiece { name: string; levels: LoadedLevel[]; bounds: { min: [number, number, number]; max: [number, number, number] };
  /** A shape to collide with, if the file has one: the piece's box, and a convex hull as corners and triangles. */
  collision?: { box: { min: number[]; max: number[] }; hull: { positions: Float32Array; indices: Uint16Array } };
  /** The piece's average colour, sRGB 0 to 255, if the file has it: for whatever stands in for the piece far off. */
  colour?: [number, number, number] }
/** A rock loaded from a GLB. `source` marks it apart from a rock built here. */
export interface LoadedRock { source: 'glb'; id: string; kind: string; pieces: LoadedPiece[]; dispose(): void;
  /** Ice: how far it lets light through, 0 to 1, if the file says it is clear (its materials then carry the glTF
   * transmission, ior and volume extensions, and are read as three's physical material). */
  clear?: number }

export interface LoadOptions {
  /** Turns a picture's bytes into something a texture can hold. The usual one is the browser's own decoder
   * (createImageBitmap); another may be given where that is missing (in a test, say). */
  picture?: (bytes: Uint8Array, mime: string) => Promise<TexImageSource | { data: Uint8Array; width: number; height: number }>;
}

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const decode = async (bytes: Uint8Array, mime: string) => createImageBitmap(new Blob([bytes as BlobPart], { type: mime }), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });

/** Reads a GLB written by the `crag` command (or exportGLB). Throws if the bytes are not one. */
export async function loadRock(glb: ArrayBuffer | Uint8Array, options: LoadOptions = {}): Promise<LoadedRock> {
  const bytes = glb instanceof Uint8Array ? glb : new Uint8Array(glb), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 28 || dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error('Not a glTF 2.0 binary file.');
  const jsonLength = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const binAt = 20 + jsonLength + 8, bin = bytes.subarray(binAt, binAt + dv.getUint32(binAt - 8, true));
  const root = json.nodes?.[json.scenes?.[json.scene ?? 0]?.nodes?.[0] ?? 0];
  if (root?.extras?.generator !== 'crag') throw new Error('This GLB was not written by Crag.');
  const viewOf = (i: number) => { const v = json.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
  // (each accessor's numbers, copied out so that they are aligned and the file's bytes can be let go)
  const numbers = (i: number) => {
    const a = json.accessors[i], raw = viewOf(a.bufferView), n = a.count * SIZES[a.type];
    const copy = raw.slice(a.byteOffset ?? 0, (a.byteOffset ?? 0) + n * (a.componentType === 5123 ? 2 : 4));
    return a.componentType === 5126 ? new Float32Array(copy.buffer, 0, n) : a.componentType === 5123 ? new Uint16Array(copy.buffer, 0, n) : new Uint32Array(copy.buffer, 0, n);
  };
  const picture = options.picture ?? decode, textures = new Map<string, THREE.Texture>(), made: THREE.Texture[] = [];
  const texture = async (index: number, srgb: boolean) => {
    const key = `${index}|${srgb}`, had = textures.get(key);
    if (had) return had;
    const image = json.images[json.textures[index].source], got = await picture(viewOf(image.bufferView), image.mimeType);
    const t = 'data' in got ? new THREE.DataTexture(got.data, got.width, got.height, THREE.RGBAFormat) : new THREE.Texture(got as unknown as HTMLImageElement);
    // (as the built rock's own textures are: the picture's first row at v = 0, wrapped to its edge)
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    t.needsUpdate = true;
    textures.set(key, t); made.push(t);
    return t;
  };
  const level = async (node: { mesh: number }): Promise<LoadedLevel> => {
    const p = json.meshes[node.mesh].primitives[0], m = json.materials[p.material], geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(numbers(p.attributes.POSITION), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(numbers(p.attributes.NORMAL), 3));
    geometry.setAttribute('tangent', new THREE.BufferAttribute(numbers(p.attributes.TANGENT), 4));
    geometry.setAttribute('uv', new THREE.BufferAttribute(numbers(p.attributes.TEXCOORD_0), 2));
    const index = numbers(p.indices);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const a = json.accessors[p.attributes.POSITION];
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(...(a.min as [number, number, number])), new THREE.Vector3(...(a.max as [number, number, number])));
    geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
    const orm = await texture(m.pbrMetallicRoughness.metallicRoughnessTexture.index, false);
    // (occlusion in red, roughness in green, metalness in blue, all from the one picture, as in a rock built here)
    // (a clear rock's materials carry the standard extensions for light let through: read back as they were written)
    const x = m.extensions ?? {}, through = x.KHR_materials_transmission, volume = x.KHR_materials_volume;
    const glass: Glass | undefined = through ? { transmission: through.transmissionFactor ?? 0, ior: x.KHR_materials_ior?.ior ?? 1.5, thickness: volume?.thicknessFactor ?? 0, attenuationColour: volume?.attenuationColor ?? [1, 1, 1], attenuationDistance: volume?.attenuationDistance ?? Infinity } : undefined;
    const material = litMaterial({ map: await texture(m.pbrMetallicRoughness.baseColorTexture.index, true), normalMap: await texture(m.normalTexture.index, false), aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 }, glass);
    material.name = m.name;
    return { geometry, material, triangles: index.length / 3 };
  };
  const pieces: LoadedPiece[] = [];
  for (const id of root.children as number[]) {
    const first = json.nodes[id], lower = ((first.extensions?.MSFT_lod?.ids ?? []) as number[]).map((i) => json.nodes[i]);
    const levels: LoadedLevel[] = [];
    for (const node of [first, ...lower]) levels.push(await level(node));
    const box = levels[0].geometry.boundingBox!;
    const facts = first.extras?.crag as { collision?: { box: { min: number[]; max: number[] }; hull: { positions: number[]; indices: number[] } }; colour?: [number, number, number] } | undefined;
    pieces.push({ name: String(first.name).replace(/_LOD\d+$/, ''), levels, bounds: { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] },
      ...(facts?.collision ? { collision: { box: facts.collision.box, hull: { positions: Float32Array.from(facts.collision.hull.positions), indices: Uint16Array.from(facts.collision.hull.indices) } } } : {}), ...(facts?.colour ? { colour: facts.colour } : {}) });
  }
  return {
    source: 'glb', id: String(root.name), kind: String(root.extras.kind ?? ''), pieces, ...(root.extras.clear > 0 ? { clear: Number(root.extras.clear) } : {}),
    dispose() { for (const p of pieces) for (const l of p.levels) { l.geometry.dispose(); l.material.dispose(); } for (const t of made) t.dispose(); },
  };
}
