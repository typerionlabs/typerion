import {describe, expect, it} from 'vite-plus/test';

import {executeEmittedCell} from '#/emittedCell.fixture.ts';
import {compileSqlCell, computeSqlExportRenameEdits, computeSqlTableProblems} from '#/sqlCells.ts';
import type {SqlSourceCell} from '#/sqlCells.ts';

/*
 * Types.
 */

type ExecutedSqlCell = {readonly rows: readonly unknown[]};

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

const CELLS_ABOVE: readonly SqlSourceCell[] = [
  {name: 'missions', language: 'data', exports: ['rows']},
  {name: 'fetch-users', language: 'py', exports: ['users', 'cutoff']}
];

/*
 * Tests.
 */

describe('computeSqlExportRenameEdits', () => {
  it("edits only the export's part of the cell's tables and parameters, as the query writes the cell", () => {
    const source = [
      'select * from CELL.Fetch_Users.people u',
      'join cell.other.people o on true',
      'where u.id > $cell.fetch_users.people -- cell.fetch_users.people',
      "and u.name <> 'cell.fetch_users.people'"
    ].join('\n');

    const renamed = (
      computeSqlExportRenameEdits(source, 'fetch-users', 'people', 'members') ?? []
    ).reduceRight((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);

    expect(renamed).toBe(
      [
        'select * from CELL.Fetch_Users.members u',
        'join cell.other.people o on true',
        'where u.id > $cell.fetch_users.members -- cell.fetch_users.people',
        "and u.name <> 'cell.fetch_users.people'"
      ].join('\n')
    );
  });
});

describe('computeSqlTableProblems', () => {
  it.each([
    [
      '-- extensions\n  INSTALL spatial',
      'INSTALL',
      "SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
    ],
    [
      "select *\nfrom read_parquet('rows.parquet')",
      'read_parquet(',
      "Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
    ],
    [
      "select *\nfrom read_json('https://example.test/rows.json')",
      "'https://example.test/rows.json'",
      "SQL cells can't read from a URL. Put the table in a data cell, or, if the site allows browser access, fetch it in a Python or TypeScript cell and query that cell."
    ]
  ])('marks unsupported capabilities in the authored source: %s', (source, marked, message) => {
    expect(describeProblems(source)).toEqual([[marked, message]]);
  });

  it('reads a cell by its name with dashes as underscores, in any case, and suggests a near one', () => {
    const query = 'select * from CELL.Fetch_Users.users join cell.fetch_user.users on true';
    expect(describeProblems(query)).toEqual([
      ['fetch_user', 'No cell above this one is named `fetch_user`. Did you mean `cell.fetch_users`?']
    ]);
  });

  it('suggests nothing for a name more than two edits away', () => {
    expect(describeProblems('select $cell.fetch_users.cut from cell.missions')).toEqual([
      ['cut', 'Cell `fetch-users` does not share `cut`.']
    ]);
  });

  it('suggests nothing for a megabyte-long name, in linear time', {tags: ['@timing']}, () => {
    const long = 'x'.repeat(MEGABYTE);
    const cells = [{name: 'catalogue', language: 'ts', exports: [`${long}y`]} as const];
    const query = `select $cell.catalogue.${long}z`;
    expect(computeMilliseconds(() => computeSqlTableProblems('counts', query, cells, []))).toBeLessThan(
      CATASTROPHIC_MS
    );
  });
});

describe('compileSqlCell', () => {
  it('imports each table and value once, checks each table, and spans both so their problems are the query’s', () => {
    const {typescript, importSpan} = compileSqlCell(
      'select * from cell.missions m join cell.missions n on true where $cell.fetch_users.cutoff > 1',
      undefined,
      ['missions', 'fetch-users']
    );
    const reads = typescript.slice(importSpan.from, importSpan.to);
    expect(reads).toMatch(
      /^import \{rows as \$t0\} from 'cell:missions';\nimport \{cutoff as \$v0\} from 'cell:fetch-users';\n/
    );
    expect(reads.endsWith('type $t0_table = $Table<$TableOf<typeof $t0>>;\n')).toBe(true);
  });

  it('keeps an unwritten query empty without inventing a schema', async () => {
    const {typescript} = compileSqlCell('-- later', undefined, []);
    const {rows} = await executeEmittedCell<ExecutedSqlCell>('query', typescript);
    expect(rows).toEqual([]);
    expect(Object.hasOwn(rows, 'columnTypes')).toBe(false);
  });

  it('keeps declared schemas private on unwritten query rows', async () => {
    const columns = [
      {name: 'value', type: 'number', hasBlank: true},
      {name: 'day', type: 'date', hasBlank: false}
    ] as const;
    const {typescript} = compileSqlCell('-- later', columns, []);
    const {rows} = await executeEmittedCell<ExecutedSqlCell>('query', typescript);
    expect(rows).toEqual([]);
    expect(Object.getOwnPropertyDescriptor(rows, 'columnTypes')).toMatchObject({
      value: columns,
      enumerable: false
    });
  });
});

/*
 * Helpers.
 */

function describeProblems(query: string): readonly (readonly [string, string])[] {
  return computeSqlTableProblems('counts', query, CELLS_ABOVE, []).map(problem => [
    query.slice(problem.span?.from, problem.span?.to),
    problem.message
  ]);
}

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
