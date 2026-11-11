import {expect, test} from 'vitest';

import {listNotebookExports} from '#/notebookExports.ts';

/*
 * Tests.
 */

test("a TypeScript exports cell shares the check's values and the types it declares or re-exports", () => {
  const source = `export {computeGlowColor} from 'cell:light';
export {stars, type Star} from 'cell:catalog';
export type {Name} from 'cell:measured';
export interface Band { readonly name: string }
export function temperatureSlider() {}`;

  const names = listNotebookExports({language: 'ts', source}, [
    'computeGlowColor',
    'stars',
    'temperatureSlider'
  ]);

  expect(names).toEqual(['computeGlowColor', 'stars', 'temperatureSlider', 'Band', 'Star', 'Name']);
});

test('a data or SQL exports cell shares its row type beside its values, and Python only its values', () => {
  expect(listNotebookExports({language: 'data', source: 'name\nmilo'}, ['rows'])).toEqual(['rows', 'Row']);
  expect(listNotebookExports({language: 'sql', source: 'select 1'}, ['rows'])).toEqual(['rows', 'Row']);
  expect(listNotebookExports({language: 'py', source: 'total = 1'}, ['total'])).toEqual(['total']);
});

test('before any check built, a cell shares only the types its source names', () => {
  expect(listNotebookExports({language: 'ts', source: 'export type Star = {};'}, undefined)).toEqual([
    'Star'
  ]);
});
