import { describe, expect, it } from 'vitest';
import { build, defaults } from '@crag/core';
import { exportGLB, readGLB } from '@crag/export';

// A clear rock (ice) is written with the standard glTF extensions for light let through; any other rock without them.
const recipe = (clear?: number) => ({ ...defaults('boulder'), id: 'test-ice', name: 'Test ice', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 }, surface: { ...defaults('boulder').surface, ...(clear === undefined ? {} : { clear }) } });

describe('exportGLB of clear ice', () => {
  it('writes transmission, ior and volume on every material, and lists them as used', async () => {
    const rock = build(recipe(0.7)), { json } = readGLB((await exportGLB(rock, recipe(0.7))).glb);
    expect(json.extensionsUsed).toEqual(['MSFT_lod', 'KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume', 'KHR_mesh_quantization']);
    expect(json.nodes[0].extras.clear).toBe(0.7);
    expect(json.materials.length).toBe(4);
    for (const m of json.materials) {
      expect(m.extensions.KHR_materials_transmission.transmissionFactor).toBe(0.7);
      expect(m.extensions.KHR_materials_ior.ior).toBe(1.31);
      expect(m.extensions.KHR_materials_volume.thicknessFactor).toBeGreaterThan(0.05);
      expect(m.extensions.KHR_materials_volume.attenuationColor.length).toBe(3);
    }
    // (one level alone has no MSFT_lod, but is still clear)
    expect(readGLB((await exportGLB(rock, recipe(0.7), { levels: [3] })).glb).json.extensionsUsed).toEqual(['KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume', 'KHR_mesh_quantization']);
  });
  it('writes none of them for a rock that is not clear', async () => {
    const rock = build(recipe()), glb = (await exportGLB(rock, recipe())).glb, { json } = readGLB(glb);
    expect(json.extensionsUsed).toEqual(['MSFT_lod', 'KHR_mesh_quantization']);
    expect(JSON.stringify(json.materials)).not.toMatch(/KHR_|extensions/);
    expect(json.nodes[0].extras.clear).toBeUndefined();
    expect(readGLB((await exportGLB(rock, recipe(), { levels: [3] })).glb).json.extensionsUsed).toEqual(['KHR_mesh_quantization']);
  });
});
