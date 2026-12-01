import { describe, expect, it } from 'vitest';
import { createCaustics } from '../src/caustics';

// The net itself is worked out on the graphics card and is looked at on the trial page (loop/gpu2/caustics.mjs);
// what can be checked here is what the page still does: no picture is made, and the light is stood where asked.
describe('caustics', () => {
  it('carries the pattern as the light\'s colour node, with no picture for the page to rewrite', () => {
    const c = createCaustics({ wave: 1.8 });
    expect(c.light.map).toBeNull();
    expect(typeof (c.light as unknown as { colorNode: unknown }).colorNode).toBe('function');
    c.dispose();
  });
  it('stands the light over the place asked for, higher as the scale grows, and aims it straight down there', () => {
    const c = createCaustics({ across: 40 });
    c.update(12.5, 3, 1, -7, 2);
    expect(c.light.target.position.toArray()).toEqual([3, 1, -7]);
    expect(c.light.position.x).toBe(3);
    expect(c.light.position.y).toBeCloseTo(1 + 240, 9);
    expect(c.light.shadow.camera.near).toBeCloseTo(120, 9);
    expect(c.light.shadow.camera.far).toBeCloseTo(360, 9);
    c.dispose();
  });
});
