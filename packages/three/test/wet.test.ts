import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { build, defaults, type Recipe } from '@crag/core';
import { createKit, createRock } from '../src/index';

// A small rock built once; the objects need no WebGL to be made (its maps are plain data textures).
const recipe: Recipe = { ...defaults('boulder'), id: 'wet-stone', name: 'Wet stone', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 } };
const rock = build(recipe);
const lits = (o: THREE.Object3D) => { const out: THREE.MeshStandardNodeMaterial[] = []; o.traverse((n) => { if ((n as THREE.Mesh).isMesh) out.push((n as THREE.Mesh).material as THREE.MeshStandardNodeMaterial); }); return out; };

describe('setWet', () => {
  it('darkens and glosses every level at 1, and gives the dry look back exactly at 0', () => {
    const o = createRock(rock), all = lits(o), dry = all.map((m) => m.roughness);
    expect(all.length).toBeGreaterThan(1);
    o.setWet(1);
    all.forEach((m, i) => { expect(m.color.r).toBeCloseTo(0.55, 5); expect(m.roughness).toBeCloseTo(dry[i] * 0.3, 5); });
    o.setWet(0.5);
    expect(all[0].color.r).toBeGreaterThan(0.55); expect(all[0].color.r).toBeLessThan(1);
    o.setWet(0);
    all.forEach((m, i) => { expect(m.color.r).toBe(1); expect(m.roughness).toBe(dry[i]); });
    o.dispose();
  });
  it('is kept across a round trip of setShow, and reaches a kit\'s pieces', () => {
    const o = createRock(rock);
    o.setWet(1); o.setShow('normal'); o.setShow('lit');
    expect(lits(o)[0].color.r).toBeCloseTo(0.55, 5);
    const k = createKit([rock, rock], [0, 1]);
    k.setWet(1);
    expect(lits(k).every((m) => Math.abs(m.color.r - 0.55) < 1e-5)).toBe(true);
    o.dispose(); k.dispose();
  });
});
