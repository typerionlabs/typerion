import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {listCellsEditedSince, planRun} from '#/runPlan.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n```ts {#a}\nexport const a = 1;\n```\n"
).notebook!;

const MIXED = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n```ts {#a}\nexport const a = 1;\n```\n\n" +
    "```py {#b}\nfrom cell.a import a\nb = a\n__all__ = ['b']\n```\n\n```ts {#c}\nexport const c = 2;\n```\n"
).notebook!;

/*
 * Tests.
 */

test('a Run sends Python cells from their source, in the notebook’s order among the TypeScript ones', () => {
  const plan = planRun(
    {
      kind: 'checked',
      result: {
        problems: [],
        built: {
          javascriptByCell: new Map([
            ['a', 'export const a = 1;'],
            ['c', 'export const c = 2;']
          ]),
          moduleUrlByPackage: new Map([['pkg', 'https://esm.sh/pkg@1.0.0']])
        },
        lockAdditions: {},
        packageFailures: []
      }
    },
    MIXED
  );

  expect(plan).toEqual({
    kind: 'run',
    cells: [
      {name: 'a', javascript: 'export const a = 1;'},
      {name: 'b', language: 'python', source: "from cell.a import a\nb = a\n__all__ = ['b']"},
      {name: 'c', javascript: 'export const c = 2;'}
    ],
    moduleUrlByPackage: new Map([['pkg', 'https://esm.sh/pkg@1.0.0']])
  });
});

test('a Run with nothing built says why instead of doing nothing', () => {
  const blocked = planRun(
    {
      kind: 'checked',
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    },
    MIXED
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
