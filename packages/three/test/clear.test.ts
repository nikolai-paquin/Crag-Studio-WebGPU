import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { build, defaults, type Recipe } from '@crag/core';
import { exportGLB } from '@crag/export';
import { createRock, loadRock, standRock } from '../src/index';

// A clear rock is drawn letting light through; the wet switch still works on it; a GLB of one loads back clear.
const recipe = (clear?: number): Recipe => ({ ...defaults('boulder'), id: 'clear-stone', name: 'Clear stone', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 }, surface: { ...defaults('boulder').surface, ...(clear === undefined ? {} : { clear }) } });
const ice = build(recipe(0.8)), rock = build(recipe());
const lits = (o: THREE.Object3D) => { const out: THREE.MeshStandardNodeMaterial[] = []; o.traverse((n) => { if ((n as THREE.Mesh).isMesh) out.push((n as THREE.Mesh).material as THREE.MeshStandardNodeMaterial); }); return out; };
const picture = async () => ({ data: new Uint8Array(16).fill(128), width: 2, height: 2 });

describe('clear ice in three.js', () => {
  it('is a physical material letting light through, with ice\'s ior, a thickness and a blue attenuation', () => {
    const o = createRock(ice), all = lits(o) as THREE.MeshPhysicalNodeMaterial[];
    expect(all.length).toBe(4);
    for (const m of all) {
      expect(m.isMeshPhysicalNodeMaterial).toBe(true);
      expect(m.transmission).toBeCloseTo(0.8, 6); expect(m.ior).toBeCloseTo(1.31, 6); expect(m.thickness).toBeGreaterThan(0.05);
      expect(m.attenuationColor.b).toBeGreaterThan(m.attenuationColor.r);
    }
    o.dispose();
  });
  it('leaves an opaque rock standard, and keeps the wet switch on ice', () => {
    expect(lits(createRock(rock)).every((m) => !(m as THREE.MeshPhysicalNodeMaterial).isMeshPhysicalNodeMaterial)).toBe(true);
    const o = createRock(ice), all = lits(o), dry = all.map((m) => m.roughness);
    o.setWet(1); all.forEach((m, i) => { expect(m.color.r).toBeCloseTo(0.55, 5); expect(m.roughness).toBeCloseTo(dry[i] * 0.3, 5); });
    o.setWet(0); all.forEach((m, i) => { expect(m.color.r).toBe(1); expect(m.roughness).toBe(dry[i]); });
    o.dispose();
    const stood = standRock(ice, [{ x: 0, y: 0, z: 0, turn: 0, scale: [1, 1, 1] }]);
    expect(lits(stood).every((m) => (m as THREE.MeshPhysicalNodeMaterial).isMeshPhysicalNodeMaterial)).toBe(true);
    stood.dispose();
  });
  it('loads back clear from its GLB, and an opaque rock\'s GLB loads back standard', async () => {
    const loaded = await loadRock((await exportGLB(ice, recipe(0.8))).glb, { picture });
    expect(loaded.clear).toBe(0.8);
    for (const l of loaded.pieces[0].levels) {
      const m = l.material as THREE.MeshPhysicalNodeMaterial;
      expect(m.isMeshPhysicalNodeMaterial).toBe(true); expect(m.transmission).toBeCloseTo(0.8, 6); expect(m.ior).toBeCloseTo(1.31, 6); expect(m.thickness).toBeGreaterThan(0.05);
    }
    loaded.dispose();
    const plain = await loadRock((await exportGLB(rock, recipe())).glb, { picture });
    expect(plain.clear).toBeUndefined();
    expect((plain.pieces[0].levels[0].material as THREE.MeshPhysicalNodeMaterial).isMeshPhysicalNodeMaterial).toBeFalsy();
    plain.dispose();
  });
});
