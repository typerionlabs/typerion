import type {RunCell} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {createReaderCellAdmission} from '#/readerProgram.ts';

/*
 * Constants.
 */

const CELLS: readonly RunCell[] = [
  {name: 'catalog', language: 'python', source: 'since = 2005'},
  {name: 'rows', language: 'sql', javascript: "import {since} from 'cell:catalog';"},
  {name: 'chart', javascript: "import {rows} from 'cell:rows';"},
  {
    name: 'summary',
    javascript: "import * as catalog from 'cell:catalog'; import * as chart from 'cell:chart';"
  },
  {name: 'other', javascript: 'export const value = 1;'},
  {name: 'both', javascript: "import * as chart from 'cell:chart'; import * as other from 'cell:other';"}
];

/*
 * Tests.
 */

test('prose waits for every code input, then joins its reached dependency closure once', async () => {
  const reach = await createReaderCellAdmission(CELLS, ['summary', 'both']);
  expect(reach('catalog')).toEqual(['catalog']);
  expect(reach('chart')).toEqual(['chart', 'summary']);
  expect(reach('chart')).toEqual(['chart']);
  expect(reach('other')).toEqual(['other', 'both']);
});

test('reaching prose admits its code closure without releasing an unrelated prose branch', async () => {
  const reach = await createReaderCellAdmission(CELLS, ['summary', 'both']);
  expect(reach('summary')).toEqual(['summary']);
  expect(reach('other')).toEqual(['other', 'both']);
});

test('prose with no cell inputs keeps its own deferred execution', async () => {
  const reach = await createReaderCellAdmission(
    [...CELLS, {name: 'independent', javascript: 'display(Date.now());'}],
    ['summary', 'independent']
  );
  expect(reach('catalog')).toEqual(['catalog']);
  expect(reach('chart')).toEqual(['chart', 'summary']);
  expect(reach('independent')).toEqual(['independent']);
});
