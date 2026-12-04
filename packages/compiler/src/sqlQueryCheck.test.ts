import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {FORGED_SQL_QUERIES} from '@typerionlabs/format/testing/sql';
import {describe, expect, it} from 'vite-plus/test';

import {computeSqlCheckRequest} from '#/sqlQueryCheck.ts';

/*
 * Constants.
 */

const CELLS_ABOVE = [
  '```csv {#missions}',
  'target,launched',
  'Mars,1965-07-14',
  '```',
  '',
  '```sql {#landed columns="target:text year:number"}',
  'select target, 1965 as year from cell.missions',
  '```',
  '',
  '```sql {#unwritten}',
  'select 1',
  '```',
  '',
  '```sql {#opaque columns="payload:other"}',
  'select 1',
  '```',
  '',
  '```ts {#orbit}',
  "export const planets = [{name: 'Mars'}];",
  '```'
].join('\n');

/*
 * Tests.
 */

describe('computeSqlCheckRequest', () => {
  it('checks a single SELECT over tables whose columns are known, with the columns each declares', () => {
    expect(
      computeSqlCheckRequest(
        readQuery(
          'select m.target, l.year from cell.missions m join cell.landed as l on m.target = l.target;'
        ),
        'query'
      )
    ).toEqual({
      source: 'select m.target, l.year from cell.missions m join cell.landed as l on m.target = l.target;',
      tables: {
        'cell.missions': [
          {name: 'target', type: 'text', hasBlank: false},
          {name: 'launched', type: 'date', hasBlank: false}
        ],
        'cell.landed': [
          {name: 'target', type: 'text', hasBlank: false},
          {name: 'year', type: 'number', hasBlank: false}
        ]
      }
    });
    expect(
      computeSqlCheckRequest(
        readQuery('select * from cell.missions where launched > $cell.orbit.since'),
        'query'
      )
    ).toBeDefined();
  });

  it('checks scalar calls without tables so DuckDB can name their missing extension', () => {
    expect(computeSqlCheckRequest(readQuery('select ST_Area(NULL)'), 'query')).toEqual({
      source: 'select ST_Area(NULL)',
      tables: {}
    });
  });

  it('never sends a file or URL scan, ATTACH, COPY or a second statement to the binder', () => {
    const sent = FORGED_SQL_QUERIES.filter(
      source => computeSqlCheckRequest(readQuery(source), 'query') !== undefined
    );

    expect(sent).toEqual([]);
  });

  it("checks nothing whose columns aren't known before it runs", () => {
    const checked = [
      'select * from cell.orbit.planets',
      'select * from cell.unwritten',
      'select * from cell.opaque',
      'select * from cell.below',
      'select * from (select * from cell.missions)'
    ].filter(source => computeSqlCheckRequest(readQuery(source), 'query') !== undefined);

    expect(checked).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** The cells above, then `source` as the cell `query`, then a table below it. */
function readQuery(source: string): readonly Cell[] {
  const read = readNotebookFile(
    `---\ntyperion: 1\n---\n\n${CELLS_ABOVE}\n\n\`\`\`sql {#query}\n${source}\n\`\`\`\n\n\`\`\`csv {#below}\nname\nMars\n\`\`\`\n`
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0]?.message}.`);
  }
  return read.notebook.cells;
}
