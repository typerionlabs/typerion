import {describe, expect, test} from 'vite-plus/test';

import {narrowPythonChoiceTypes} from '#/pythonChoiceTypes.ts';

/*
 * Tests.
 */

describe('narrowPythonChoiceTypes', () => {
  test('types a choice by its options, from a list literal or a name bound to one', () => {
    const source = [
      "DAYS = ['Mon', 'Tue']",
      "method = ui.choice(\n    options=['Transit', \"Radial Velocity\"],\n    value='Transit',\n)",
      "rest = multiselect(options=DAYS, value=['Mon'])"
    ].join('\n');
    const types = new Map([
      ['method', 'string'],
      ['rest', 'string[]']
    ]);

    expect([...narrowPythonChoiceTypes(source, types)]).toEqual([
      ['method', '"Transit" | "Radial Velocity"'],
      ['rest', '("Mon" | "Tue")[]']
    ]);
  });

  test("keeps the checker's type for a hint, a rebound name, or options it can't spell", () => {
    const source = [
      "DAYS = ['Mon', 'Tue']",
      "DAYS += ['Wed']",
      "label: str = choice(options=['a', 'b'], value='a')",
      "later = choice(options=['a', 'b'], value='a')",
      'later = later.upper()',
      'size = choice(options=[1, 2], value=1)',
      "rest = multiselect(options=DAYS, value=['Mon'])",
      "picked = choice(options=['a', 'b'], value='a')"
    ].join('\n');
    const types = new Map([
      ['label', 'string'],
      ['later', 'string'],
      ['size', 'number | bigint | boolean'],
      ['rest', 'string[]'],
      ['picked', 'unknown']
    ]);

    expect(narrowPythonChoiceTypes(source, types)).toBe(types);
  });
});
