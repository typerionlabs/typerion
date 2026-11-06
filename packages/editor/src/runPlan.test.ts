import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {listCellsEditedSince, planRun} from '#/runPlan.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n```ts {#a}\nexport const a = 1;\n```\n"
).notebook!;

/*
 * Tests.
 */

test('a Run with nothing built says why instead of doing nothing', () => {
  const blocked = planRun(
    {
      kind: 'checked',
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    },
    NOTEBOOK
  );
  const crashed = planRun({kind: 'crashed', message: 'The checker stopped.'}, NOTEBOOK);

  expect(blocked).toMatchObject({kind: 'blocked', reason: expect.stringContaining('type errors')});
  expect(crashed).toMatchObject({kind: 'blocked', reason: expect.stringContaining('The checker stopped.')});
});

test('the cells edited after a run started waiting stay marked, and the rest clear', () => {
  const lastEditByCell = new Map([
    ['before', 2],
    ['during', 5]
  ]);

  expect(listCellsEditedSince(lastEditByCell, 3)).toEqual(['during']);
});
