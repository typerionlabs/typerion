import {computeTextSha256} from '@typerionlabs/format/hash';
import {RECORDED_TABLE_ID} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';

import {createRecordedFigureLoader} from '#/recordedFigures.ts';

/*
 * Constants.
 */

const FIGURE = {
  kind: 'svg',
  markup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  data: {columns: [{name: 'x', align: 'end'}], rows: [['1']], rowCount: 1}
} as const;

/*
 * Tests.
 */

test('a figure loads once for every frame that shows it, its data under the identity no run issues', async () => {
  const json = JSON.stringify(FIGURE);
  const hash = await computeTextSha256(json);
  const read = vi.fn(async () => json);
  const load = createRecordedFigureLoader(read);

  const [first, second] = await Promise.all([load(hash), load(hash)]);

  expect(first).toEqual({...FIGURE, data: {...FIGURE.data, tableId: RECORDED_TABLE_ID}});
  expect(second).toBe(first);
  expect(read).toHaveBeenCalledOnce();
});

test.each([
  ['missing', async () => undefined],
  ['not its hash', async () => JSON.stringify({...FIGURE, markup: '<svg></svg>'})],
  [
    'unreachable',
    async () => {
      throw new Error('Offline.');
    }
  ]
])('a figure file %s gives no figure, and says why once', async (_name, read) => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const load = createRecordedFigureLoader(read);
  const hash = await computeTextSha256(JSON.stringify(FIGURE));

  expect(await load(hash)).toBeUndefined();
  expect(await load(hash)).toBeUndefined();
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});
