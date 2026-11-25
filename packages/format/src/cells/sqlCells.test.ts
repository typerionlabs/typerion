import {describe, expect, it} from 'vite-plus/test';

import {listSqlParameterMentions, listSqlTableMentions} from '#/cells/sqlCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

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

  it('ignores table names inside dollar-quoted literals', () => {
    const source = [
      'select $$from cell.hidden join cell.hidden_too$$,',
      '$body$from cell.other_hidden, $$join cell.nested$$$body$',
      'from cell.planets as p'
    ].join('\n');
    expect(
      listSqlTableMentions(source).map(mention => ({
        name: source.slice(mention.from, mention.to),
        alias: mention.alias
      }))
    ).toEqual([{name: 'cell.planets', alias: 'p'}]);
  });

  it.each([
    ['tables', 'from a, '.repeat(MEGABYTE / 8)],
    ['unclosed strings and comments', "' /* -- ".repeat(MEGABYTE / 8)]
  ])('scans a megabyte of %s in linear time', {tags: ['@timing']}, (_, source) => {
    expect(computeMilliseconds(() => listSqlTableMentions(source))).toBeLessThan(CATASTROPHIC_MS);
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

  it('keeps dollar-quoted contents opaque and preserves following parameter offsets', () => {
    const source = [
      "select '🪐', $$prefix $cell.hidden.value suffix$$,",
      '$Body$ -- $cell.hidden_again.value',
      "$$ ' $body$ $cell.wrong_case.value $Body$,",
      '$cell.controls.since'
    ].join('\n');
    const from = source.lastIndexOf('$cell.controls.since');
    expect(listSqlParameterMentions(source)).toEqual([
      {
        name: 'cell.controls.since',
        cellText: 'controls',
        exportName: 'since',
        from,
        to: from + '$cell.controls.since'.length,
        cellFrom: from + '$cell.'.length,
        cellTo: from + '$cell.controls'.length
      }
    ]);
  });

  it.each(['$$', '$body$'])('keeps an unfinished %s literal opaque while authoring', delimiter => {
    const source = `select $cell.visible.value, ${delimiter} $cell.hidden.value from cell.hidden`;
    expect(listSqlParameterMentions(source).map(mention => mention.name)).toEqual(['cell.visible.value']);
    expect(listSqlTableMentions(source)).toEqual([]);
  });

  it.each(['value$tag$', '"$tag$"', '"part""$tag$"'])(
    'does not open a dollar-quoted literal inside identifier %s',
    identifier => {
      const source = `select ${identifier}, $cell.controls.since from cell.planets`;
      expect(listSqlParameterMentions(source).map(mention => mention.name)).toEqual(['cell.controls.since']);
      expect(listSqlTableMentions(source).map(mention => source.slice(mention.from, mention.to))).toEqual([
        'cell.planets'
      ]);
    }
  );
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
