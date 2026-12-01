import { describe, expect, it } from 'vitest';
import { BUDGET, defaults, KINDS, LAYERS, normalise, schema, sizeClass, validate, fieldUi } from '@crag/core';

describe('recipe', () => {
  it('has defaults that are valid for every kind', () => {
    for (const k of KINDS) expect(validate(defaults(k))).toEqual([]);
  });
  it('fills missing fields from the defaults', () => {
    const r = normalise({ version: 1, id: 'a', name: 'A', kind: 'boulder', seed: 3, form: { width: 2 } });
    expect(r.form.width).toBe(2);
    expect(r.form.height).toBe(defaults('boulder').form.height);
    expect(r.fabric).toEqual(defaults('boulder').fabric);
  });
  it('says what is wrong in plain English', () => {
    expect(validate(null)).toEqual(['The recipe must be a JSON object.']);
    expect(validate({ version: 1, id: 'a', name: 'A', kind: 'tree', seed: 1 })[0]).toContain('"kind" must be one of');
    const bad = validate({ version: 1, id: 'Bad Id', name: 'A', kind: 'boulder', seed: -1, form: { width: 99, nope: 1 }, extra: 1, surface: { colour: 'red' }, break: { depth: 1.5 } });
    expect(bad.join('\n')).toContain('"id" must be');
    expect(bad.join('\n')).toContain('"seed" must be');
    expect(bad.join('\n')).toContain('"form.width" must be a number from 0.05 to 12.');
    expect(bad.join('\n')).toContain('Unknown field "form.nope".');
    expect(bad.join('\n')).toContain('Unknown field "extra".');
    expect(bad.join('\n')).toContain('"surface.colour" must be a colour like');
    expect(bad.join('\n')).toContain('"break.depth" must be a whole number');
    expect(() => normalise({ kind: 'boulder' })).toThrow(/Not a valid recipe/);
  });
  it('gives every field a label and a help line', () => {
    for (const k of KINDS) for (const l of LAYERS) for (const f of schema(k)[l]) {
      const ui = fieldUi(k, l, f);
      expect(ui.label, `${l}.${f.key}`).not.toBe(f.key);
      expect(ui.help.length, `${l}.${f.key}`).toBeGreaterThan(10);
    }
  });
  it('budgets by the largest dimension', () => {
    const r = defaults('boulder');
    expect(sizeClass({ ...r, form: { ...r.form, width: 0.4, height: 0.3, depth: 0.5 } })).toBe('stone');
    expect(sizeClass(r)).toBe('boulder');
    expect(sizeClass({ ...r, form: { ...r.form, width: 6 } })).toBe('block');
    expect(BUDGET.boulder.triangles).toEqual([8000, 1200, 350, 80]);
  });
});
