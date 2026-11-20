import {describe, expect, test} from 'vite-plus/test';

import {narrowPythonChoiceTypes} from '#/pythonChecker/pythonChoiceTypes.ts';

/*
 * Constants.
 */

const CHOICE_TYPES: ReadonlyMap<string, string> = new Map([['method', 'string']]);

/*
 * Tests.
 */

describe('narrowPythonChoiceTypes', () => {
  test('types a choice by its options, from a list literal or a name bound to one', () => {
    const source = [
      'import typerion.input as ui',
      'from typerion.input import multiselect as pick_many',
      "DAYS = ['Mon', 'Tue']",
      "method = ui.choice(\n    options=['Transit', \"Radial Velocity\"],\n    value='Transit',\n)",
      "rest = pick_many(options=DAYS, value=['Mon'])"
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

  test.each([
    ['a binding inside a block', "if True:\n    method = 'other'"],
    ['an augmented assignment', "method += 'x'"],
    ['a loop', "for method in ['x']:\n    pass"],
    ['a with', "with open('f') as method:\n    pass"],
    ['an import', 'from os import sep as method'],
    ['a global', "def f():\n    global method\n    method = 'x'"],
    ['a tuple target', "other, method = 1, 'x'"]
  ])("keeps the checker's type for a name rebound by %s", (_label, rebinding) => {
    const source = [
      'from typerion.input import choice',
      "method = choice(options=['a', 'b'], value='a')",
      rebinding
    ].join('\n');

    expect(narrowPythonChoiceTypes(source, CHOICE_TYPES)).toBe(CHOICE_TYPES);
  });

  test.each([
    ['triple-quoted', "options=['''a''', 'b']"],
    ['joined by adjacency', "options=['a' 'b']"],
    ['prefixed', "options=[f'a', 'b']"],
    ['not text', 'options=[1, 2]'],
    ['a list bound twice', 'options=DAYS'],
    ['a list changed in place', 'options=OTHER']
  ])("keeps the checker's type for options %s", (_label, options) => {
    const source = [
      'from typerion.input import choice',
      "DAYS = ['a']",
      "DAYS = ['b']",
      "OTHER = ['a']",
      "OTHER.append('c')",
      `method = choice(${options}, value='a')`
    ].join('\n');

    expect(narrowPythonChoiceTypes(source, CHOICE_TYPES)).toBe(CHOICE_TYPES);
  });

  test.each([
    ['from another module', "from random import choice\nmethod = choice(options=['a'], value='a')"],
    ['through another alias', "import random as ui\nmethod = ui.choice(options=['a'], value='a')"],
    [
      'rebound after its import',
      "from typerion.input import choice\nchoice = len\nmethod = choice(options=['a'], value='a')"
    ],
    ['with a hint', "from typerion.input import choice\nmethod: str = choice(options=['a'], value='a')"],
    ['under a checker type of its own', "from typerion.input import choice\nmethod = choice(options=['a'])"]
  ])("keeps the checker's type for a call %s", (label, source) => {
    const types = label.startsWith('under') ? new Map([['method', 'unknown']]) : CHOICE_TYPES;

    expect(narrowPythonChoiceTypes(source, types)).toBe(types);
  });
});
