import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {planRun} from '#/runPlan.ts';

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
