import {describe, expect, it} from 'vite-plus/test';

import {listSqlParameterMentions, listSqlTableMentions} from '#/cells/sqlCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/** Far above a linear scan of a megabyte, and far below a quadratic one. */
const BUDGET_MS = 300;

/*
 * Tests.
 */

describe('listSqlTableMentions', () => {
  it('reads every table a `from` or `join` lists, with its parts and alias, and no function', () => {
    const source = [
      'select * from cell.planets p, cell . catalogue . moons as m',
      "join read_csv('x.csv') on true",
      "left join cell.missions where note = 'from cell.hidden' -- from cell.commented"
    ].join('\n');
    expect(
      listSqlTableMentions(source).map(mention => ({
        parts: mention.parts.map(part => part.text),
        name: source.slice(mention.from, mention.to),
        alias: mention.alias
      }))
    ).toEqual([
      {parts: ['cell', 'planets'], name: 'cell.planets', alias: 'p'},
      {parts: ['cell', 'catalogue', 'moons'], name: 'cell . catalogue . moons', alias: 'm'},
      {parts: ['cell', 'missions'], name: 'cell.missions', alias: undefined}
    ]);
  });

  it.each([
    ['tables', 'from a, '.repeat(MEGABYTE / 8)],
    ['unclosed strings and comments', "' /* -- ".repeat(MEGABYTE / 8)]
  ])('scans a megabyte of %s in linear time', (_, source) => {
    expect(computeMilliseconds(() => listSqlTableMentions(source))).toBeLessThan(BUDGET_MS);
  });
});

describe('listSqlParameterMentions', () => {
  it('reads each parameter outside a string, with where its cell is named', () => {
    const source = "where day > $cell.controls.since and note <> '$cell.hidden.x' and $cell.picks";
    expect(
      listSqlParameterMentions(source).map(({name, cellText, exportName}) => ({name, cellText, exportName}))
    ).toEqual([
      {name: 'cell.controls.since', cellText: 'controls', exportName: 'since'},
      {name: 'cell.picks', cellText: 'picks', exportName: undefined}
    ]);
  });
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
