import {describe, expect, it} from 'vite-plus/test';

import {
  describeSqlCapabilityError,
  findSqlCapabilityProblem,
  readSqlExtensionProblem
} from '#/cells/sqlCapabilities.ts';

/*
 * Tests.
 */

describe('SQL capability diagnostics', () => {
  it.each(['-- install is a command\n  InStAlL spatial', 'select 1; /* before loading */ LoAd json'])(
    'locates an extension command without treating comments as commands: %s',
    source => {
      const problem = findSqlCapabilityProblem(source);
      expect(problem?.message).toBe(
        "SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
      );
      expect(source.slice(problem?.from, problem?.to).toLowerCase()).toMatch(/^(install|load)$/);
    }
  );

  it.each([
    "select 'INSTALL spatial; LOAD json'",
    'select $$; INSTALL spatial$$',
    'select $tag$; LOAD spatial$tag$',
    'select load from cell.data',
    '-- LOAD spatial\nselect 1',
    'select "measure; LOAD json" from cell.data',
    '/* outer /* inner */ ; LOAD json */ select 1',
    "select E'quoted\\'; LOAD json' as value",
    'select "load" from cell.data'
  ])('leaves quoted text, names and comments alone: %s', source => {
    expect(findSqlCapabilityProblem(source)).toBeUndefined();
  });

  it.each([
    "select * from read_parquet('data/rows.parquet')",
    'select * from parquet_scan($cell.files.path)',
    'select * from "read_parquet"(\'data/rows.parquet\')',
    "select * from 'data/rows.PARQUET'",
    "select * from 'https://example.test/rows.parquet?download=1'"
  ])('diagnoses Parquet before binding: %s', source => {
    expect(findSqlCapabilityProblem(source)?.message).toBe(
      "Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
    );
  });

  it.each([
    "select * from 'data/rows.csv'",
    "select * from read_csv('./data/rows.csv')",
    "select * from read_json('/data/rows.json')",
    "select 'https://example.test/rows.parquet' as address",
    "select * from read_csv(/* 'https://example.test/rows.csv' */ 'data/rows.csv')",
    'select read_parquet from cell.data',
    'select "old read_parquet(" from cell.data',
    'select * from cell.data as read_parquet(value)',
    'with read_parquet(value) as (select 1) select * from read_parquet',
    "-- read_parquet('data/rows.parquet')\nselect 1"
  ])('preserves notebook files and ordinary strings: %s', source => {
    expect(findSqlCapabilityProblem(source)).toBeUndefined();
  });

  it('normalizes an implicit Parquet scan that only DuckDB identifies in a relation list', () => {
    expect(
      describeSqlCapabilityError(
        "select * from cell.rows, 'data/rows.parquet'",
        'Table Function with name "read_parquet" is not in the catalog, but it exists in the parquet extension.'
      )
    ).toBe(
      "Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
    );
  });

  it.each([
    ['ST_Area', 'spatial'],
    ['H3_Cell_To_Parent', 'h3'],
    ['Unlisted_Function', 'future_extension']
  ])('uses DuckDB’s extension name and the author’s function spelling for %s', (name, extension) => {
    const problem = readSqlExtensionProblem(
      `select ${name}(NULL)`,
      `Catalog Error: Scalar Function with name "${name.toLowerCase()}" is not in the catalog, but it exists in the ${extension} extension.\nPlease try installing and loading the ${extension} extension:\nINSTALL ${extension};\nLOAD ${extension};`
    );
    expect(problem).toEqual({
      name,
      message: `${name} needs DuckDB's ${extension} extension, which isn't available in the browser.`
    });
  });

  it('keeps errors that name no extension and does not borrow a function spelling from a string', () => {
    expect(
      readSqlExtensionProblem('select missing(1)', 'Scalar Function with name missing does not exist!')
    ).toBeUndefined();
    expect(
      readSqlExtensionProblem(
        "select 'ST_Area(1)'",
        'Scalar Function with name "st_area" is not in the catalog, but it exists in the spatial extension.'
      )
    ).toBeUndefined();
  });
});
