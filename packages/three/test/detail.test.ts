import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { build, defaults, type Recipe } from '@crag/core';
import { closeUp, createRock, texelOf } from '../src/index';
import { laidOn } from '../src/layers';

const recipe: Recipe = { ...defaults('boulder'), id: 'test-stone', name: 'Test stone', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 } };
const rock = build(recipe);
const lit = (object: THREE.Object3D) => { const out: THREE.MeshStandardNodeMaterial[] = []; object.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push((o as THREE.Mesh).material as THREE.MeshStandardNodeMaterial); }); return out; };

describe('close-up detail', () => {
  it('measures a texel: a unit square over the whole of a 100-pixel picture is a hundredth of a metre a texel', () => {
    expect(texelOf([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3], 100)).toBeCloseTo(0.01, 9);
    const l = rock.pieces[0].levels[0], texel = texelOf(l.positions, l.uvs, l.indices, l.maps!.size);
    expect(texel).toBeGreaterThan(0.0003); expect(texel).toBeLessThan(0.01);
  });
  it('is laid on the two fullest levels of a built rock, and on none when switched off', () => {
    const on = lit(createRock(rock)), off = lit(createRock(rock, { detail: false }));
    expect(on.map((m) => laidOn(m).includes('crag-grain'))).toEqual([true, true, false, false]);
    expect(on[0].normalNode && on[0].aoNode && on[0].metalnessNode).toBeTruthy();
    expect(off.map((m) => laidOn(m).length)).toEqual([0, 0, 0, 0]);
    expect(off[0].normalNode).toBeNull();
    // (relief alone: no grain layer, the pictures still read aside)
    const relief = lit(createRock(rock, { detail: { grain: 0 } }));
    expect(laidOn(relief[0])).toEqual(['crag-relief']);
  });
  it('leaves clear ice alone, and does nothing a second time', () => {
    const m = lit(createRock(rock))[0], glass = new THREE.MeshPhysicalNodeMaterial({ transmission: 1 });
    const t = new THREE.Texture(), of = { height: t, heightRange: 0.01, colour: t, normal: t, orm: t, size: 512, texel: 0.001 };
    closeUp(glass, of); expect(glass.normalNode).toBeNull();
    const before = m.normalNode; closeUp(m, of); expect(laidOn(m).filter((k) => k === 'crag-grain').length).toBe(1); expect(m.normalNode).toBe(before);
  });
});
