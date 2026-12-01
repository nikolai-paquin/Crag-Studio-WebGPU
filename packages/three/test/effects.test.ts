import { describe, expect, it } from 'vitest';
import { anyEffect, EFFECTS, effectsOf } from '../src/effects';

// The pipeline itself needs a graphics card and is looked at on the trial page (loop/gpu2/effects.mjs); what can be
// checked here is how the stage decides whether to make one at all, since with none it must draw as it always did.
describe('effects', () => {
  it('counts as off unless one is asked for by name', () => {
    expect(anyEffect(undefined)).toBe(false);
    expect(anyEffect(null)).toBe(false);
    expect(anyEffect({})).toBe(false);
    expect(anyEffect({ bounce: false, smooth: false, reflections: false })).toBe(false);
    for (const name of EFFECTS) expect(anyEffect({ [name]: true })).toBe(true);
  });
  it('reads anything not set as off', () => {
    expect(effectsOf(undefined)).toEqual({ bounce: false, smooth: false, reflections: false });
    expect(effectsOf({ smooth: true })).toEqual({ bounce: false, smooth: true, reflections: false });
  });
});
