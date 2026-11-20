import {expect, test} from 'vitest';

import {computeNotebookExports} from '#/notebookExports.ts';

/*
 * Tests.
 */

test("a TypeScript exports cell shares the check's values and the types it declares or re-exports", () => {
  const source = `export {computeGlowColor} from 'cell:light';
export {stars, type Star} from 'cell:catalog';
export type {Name} from 'cell:measured';
export interface Band { readonly name: string }
export function temperatureSlider() {}`;

  const {names} = computeNotebookExports(
    {language: 'ts', source},
    ['computeGlowColor', 'stars', 'temperatureSlider'],
    undefined
  );

  expect(names).toEqual(['computeGlowColor', 'stars', 'temperatureSlider', 'Band', 'Star', 'Name']);
});

test('a data or SQL exports cell shares its row type beside its values, and Python only its values', () => {
  expect(computeNotebookExports({language: 'data', source: 'name\nmilo'}, ['rows'], undefined).names).toEqual(
    ['rows', 'Row']
  );
  expect(computeNotebookExports({language: 'sql', source: 'select 1'}, ['rows'], undefined).names).toEqual([
    'rows',
    'Row'
  ]);
  expect(computeNotebookExports({language: 'py', source: 'total = 1'}, ['total'], undefined).names).toEqual([
    'total'
  ]);
});

test('before any check built, a cell shares only the types its source names', () => {
  expect(
    computeNotebookExports({language: 'ts', source: 'export type Star = {};'}, undefined, undefined).names
  ).toEqual(['Star']);
});

test('a notebook with an address gets the line once its values are known, and a draft none', () => {
  const cell = {language: 'ts', source: 'export type Star = {};\nexport const glow = 1;'} as const;

  expect(computeNotebookExports(cell, ['glow'], 'typerion:@milo/stars').importText).toBe(
    "import {glow, type Star} from 'typerion:@milo/stars';"
  );
  expect(computeNotebookExports(cell, ['glow'], undefined).importText).toBeUndefined();
  expect(computeNotebookExports(cell, undefined, 'typerion:@milo/stars').importText).toBeUndefined();
});
