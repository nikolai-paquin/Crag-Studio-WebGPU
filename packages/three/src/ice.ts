// Clear ice: a rock whose recipe has `surface.clear` is drawn letting light through, with three's physical node material
// (its transmission, index of refraction and volume), the same three things the exporter writes as the glTF
// extensions KHR_materials_transmission, KHR_materials_ior and KHR_materials_volume (Khronos Group, 2021-2022).
// Thickness cannot be worked out per pixel at run time, so the whole piece is given one: half its least breadth.
import * as THREE from 'three/webgpu';

/** Ice's index of refraction (1.31, at visible wavelengths), the colour white light becomes after passing through
 * `attenuationDistance` metres of it (linear light: glacier ice takes out the red first, so it is blue), and that distance. */
export const ICE = { ior: 1.31, attenuationColour: [0.35, 0.68, 0.9] as [number, number, number], attenuationDistance: 1 };

/** How a clear piece is drawn: how much light goes through, and the rest of its volume. */
export interface Glass { transmission: number; ior: number; thickness: number; attenuationColour: [number, number, number]; attenuationDistance: number }

/** One thickness for a whole piece, metres, from its box: half its least breadth (no less than 5 cm). */
export const thicknessOf = (b: { min: readonly number[]; max: readonly number[] }) => Math.max(0.05, 0.5 * Math.min(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]));

/** What a built piece of a rock with `clear` above 0 is drawn as; undefined for opaque rock. */
export const glassOf = (clear: number | undefined, bounds: { min: readonly number[]; max: readonly number[] }): Glass | undefined =>
  clear && clear > 0 ? { transmission: Math.min(1, clear), ior: ICE.ior, thickness: thicknessOf(bounds), attenuationColour: ICE.attenuationColour, attenuationDistance: ICE.attenuationDistance } : undefined;

/** The lit material for a level: the standard node material for rock, the physical one letting light through for
 * clear ice. Either way it is a MeshStandardNodeMaterial (the physical one is a kind of it), so the wet switch, a
 * scene's own dressing and the layers (layers.ts) work on both. */
export function litMaterial(params: THREE.MeshStandardNodeMaterialParameters, glass?: Glass): THREE.MeshStandardNodeMaterial {
  if (!glass) return new THREE.MeshStandardNodeMaterial(params);
  const [r, g, b] = glass.attenuationColour;
  return new THREE.MeshPhysicalNodeMaterial({ ...params, transmission: glass.transmission, ior: glass.ior, thickness: glass.thickness, attenuationColor: new THREE.Color(r, g, b), attenuationDistance: glass.attenuationDistance });
}
