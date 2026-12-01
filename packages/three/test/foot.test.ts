import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createFoot } from '../src/foot';
import { fading } from '../src/many';
import { laidOn, lay } from '../src/layers';

// The blend itself is a shader and is judged in pictures (scripts/slope.mjs, with and without &foot=none). What can
// be checked here is that it is laid on a material after what was laid before it, without undoing that.
const land = { height: new Float32Array(16), size: 4, extent: 30 };

describe('the foot blend', () => {
  it('is laid after whatever the material already had, and the fade after it', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    expect(lay(material, 'first', { colour: (rgb) => rgb })).toBe(true);
    const colour = material.colorNode, rough = material.roughnessNode;
    expect(colour).not.toBeNull(); expect(rough).not.toBeNull();
    const foot = createFoot({ ...land, colour: '#8a6046' });
    foot.install(material);
    fading(material);
    expect(laidOn(material)).toEqual(['first', 'crag-foot', 'crag-fade']);
    // (the material keeps the one colour node and the one roughness node: the layers are read when it is drawn)
    expect(material.colorNode).toBe(colour); expect(material.roughnessNode).toBe(rough);
    foot.dispose();
  });
  it('is laid once on a material, however often it is installed', () => {
    const material = new THREE.MeshStandardNodeMaterial(), foot = createFoot({ ...land, colour: new Uint8Array(64), band: 0.8, strength: 0.7 });
    foot.install(material); foot.install(material); fading(material); fading(material);
    expect(laidOn(material)).toEqual(['crag-foot', 'crag-fade']);
    expect(lay(material, 'crag-foot', {})).toBe(false);
    foot.dispose();
  });
  it('leaves a material with nothing laid on it as three made it', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    expect(material.colorNode).toBeNull(); expect(laidOn(material)).toEqual([]);
  });
});
