import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeRecordedCell} from '#/runRecordings.ts';

/*
 * Constants.
 */

const COLUMNS = [
  {name: 'planet', type: 'text', hasBlank: false},
  {name: 'au', type: 'number', hasBlank: false}
] as const;

const R_SOURCE = "#' @export\nmoons <- 1";

const SHARES = [{name: 'moons', type: 'number'}];

const CELLS =
  readNotebookFile(
    [
      '---',
      'typerion: 1',
      '---',
      '```ts {#planets}',
      'export const n = 1;',
      '```',
      '```r {#frames}',
      R_SOURCE,
      '```',
      '```sql {#farthest}',
      'select 1 as au',
      '```'
    ].join('\n')
  ).notebook?.cells ?? [];

const [PLANETS, FRAMES, QUERY] = CELLS;

/*
 * Tests.
 */

describe('computeRecordedCell', () => {
  it("records a query's columns its run found, and changes nothing when the cell already has them", () => {
    const recorded = computeRecordedCell(QUERY, finished('farthest', {columns: COLUMNS}));

    expect(recorded).toEqual({...QUERY, columns: COLUMNS});
    expect(computeRecordedCell(recorded, finished('farthest', {columns: [...COLUMNS]}))).toBeUndefined();
  });

  it('records a changed column, and nothing for a run that reported none or for a TypeScript cell', () => {
    const recorded = computeRecordedCell(QUERY, finished('farthest', {columns: COLUMNS}));
    const widened = [COLUMNS[0], {name: 'au', type: 'number', hasBlank: true}] as const;

    expect(computeRecordedCell(recorded, finished('farthest', {columns: widened}))).toEqual({
      ...QUERY,
      columns: widened
    });
    expect(computeRecordedCell(recorded, finished('farthest', {}))).toBeUndefined();
    expect(computeRecordedCell(PLANETS, finished('planets', {columns: COLUMNS}))).toBeUndefined();
  });

  it("records an R cell's shares only for the source that ran", () => {
    const ran = finished('frames', {rShares: {source: R_SOURCE, shares: SHARES}});
    const stale = finished('frames', {rShares: {source: 'moons <- 2', shares: SHARES}});

    expect(computeRecordedCell(FRAMES, ran)).toEqual({...FRAMES, shares: SHARES});
    expect(computeRecordedCell(FRAMES, stale)).toBeUndefined();
  });
});

/*
 * Helpers.
 */

function finished(
  name: string,
  fields: Pick<Parameters<typeof computeRecordedCell>[1], 'columns' | 'rShares'>
): Parameters<typeof computeRecordedCell>[1] {
  const message = {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name,
    durationMs: 0
  } as const;
  return {...message, exports: [], controls: [], ...fields};
}
