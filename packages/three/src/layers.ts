// Layers on a rock's lit material. Several things each change a piece's colour or roughness after its maps are
// read: a scene's own dressing (a land's shadow, say), the foot blend (foot.ts), the fade between levels of detail
// (many.ts). A node material has one colour node and one roughness node, so they cannot each set their own: they
// are laid here, in the order given, and the two nodes are made from all of them.
import type * as THREE from 'three/webgpu';
import { Fn, materialColor, materialRoughness, vec4 } from 'three/tsl';

/** A node, as three's shading language hands them about. Its own types do not follow a chain of calls, so the
 * adapter's node code is checked by its pictures (the gate's screenshots), not by the compiler. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

/** One layer: given the colour so far (linear, three parts) or the roughness so far, it returns the new one.
 * `builder` is three's own, for a layer that depends on what is being drawn (whether the mesh has a fade for each
 * copy, say). */
export interface Layer { colour?: (rgb: N, builder: N) => N; roughness?: (rough: N, builder: N) => N }

const laid = new WeakMap<THREE.Material, Map<string, Layer>>();
const bases = new WeakMap<THREE.Material, { colour: () => N; roughness: () => N }>();

/** Gives a material another colour and roughness for its layers to start from than three's own (which reads the
 * maps where the mesh says): close-up relief reads them a little aside (detail.ts). Set before the first layer. */
export function base(material: THREE.MeshStandardNodeMaterial, from: { colour: () => N; roughness: () => N }): void { bases.set(material, from); }

/** Lays a layer on a lit material, after those already laid. A `key` is laid once: a second call with it does
 * nothing and returns false. */
export function lay(material: THREE.MeshStandardNodeMaterial, key: string, layer: Layer): boolean {
  let layers = laid.get(material);
  if (!layers) {
    const all = (layers = new Map<string, Layer>());
    laid.set(material, all);
    // (the colour and roughness three would have used, the maps and the material's own colour and roughness in
    // them, so the wet switch still works, then each layer in turn)
    material.colorNode = Fn((builder: N) => { const base: N = vec4((bases.get(material)?.colour() ?? materialColor) as N); let rgb: N = base.rgb; for (const l of all.values()) if (l.colour) rgb = l.colour(rgb, builder); return vec4(rgb, base.a); })();
    material.roughnessNode = Fn((builder: N) => { let rough: N = bases.get(material)?.roughness() ?? materialRoughness; for (const l of all.values()) if (l.roughness) rough = l.roughness(rough, builder); return rough; })();
  }
  if (layers.has(key)) return false;
  layers.set(key, layer);
  material.needsUpdate = true;
  return true;
}

/** The keys of the layers laid on a material, in the order they are applied. */
export const laidOn = (material: THREE.Material): string[] => [...(laid.get(material)?.keys() ?? [])];
