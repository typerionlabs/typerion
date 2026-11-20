import type {SqlCompletionCatalog} from '@typerionlabs/compiler';
import {expect, test} from 'vite-plus/test';

import {computeSqlCompletions} from '#/sqlCompletion.ts';

/*
 * Constants.
 */

const CATALOG: SqlCompletionCatalog = {
  tables: [
    {
      name: 'sales',
      cellName: 'sales',
      exportName: 'rows',
      kind: 'data',
      columns: [
        {name: 'amount', type: 'number', hasBlank: false},
        {name: 'region', type: 'text', hasBlank: false},
        {name: 'quote"column', type: 'text', hasBlank: false},
        {name: 'order', type: 'number', hasBlank: false}
      ]
    },
    {
      name: 'other.rows',
      cellName: 'other',
      exportName: 'rows',
      kind: 'ts',
      columns: [
        {name: 'amount', type: 'number', hasBlank: false},
        {name: 'city', type: 'text', hasBlank: false}
      ]
    }
  ],
  values: [{name: 'config.limit', cellName: 'config', exportName: 'limit', kind: 'ts', type: 'number'}],
  names: [{name: 'unknown.result', cellName: 'unknown', exportName: 'result', kind: 'py'}]
};

/*
 * Tests.
 */

test('offers tables and name-only exports after FROM and JOIN', () => {
  expect(complete('select * from sa')?.options).toEqual([
    {label: 'sales', type: 'class', detail: 'data table'}
  ]);
  expect(complete('select * join unknown.')?.options).toEqual([
    {label: 'unknown.result', type: 'text', detail: 'py export (kind unknown)'}
  ]);
  expect(complete('select * from other.')?.options[0]?.label).toBe('other.rows');
});

test('completes alias and table columns without replacing qualifiers', () => {
  const source = 'select s.am from sales as s';
  const offset = source.indexOf('am') + 2;
  expect(complete(source, 'automatic', offset)).toEqual({
    from: offset - 2,
    options: [{label: 'amount', type: 'property', detail: 'number', apply: 'amount'}]
  });
  expect(
    complete('select rows.c from other.rows rows', 'automatic', 'select rows.c'.length)?.options.map(
      option => option.label
    )
  ).toContain('city');
  expect(complete('select unknown.result.')?.options).toEqual([]);
});

test('completes table lists and spaced qualifiers using the shared SQL scanner', () => {
  expect(complete('select * from sales, oth')?.options.map(option => option.label)).toEqual(['other.rows']);
  const source = 'select s . am from sales s';
  const offset = source.indexOf('am') + 2;
  expect(complete(source, 'automatic', offset)).toMatchObject({
    from: offset - 2,
    options: [{label: 'amount', type: 'property', detail: 'number', apply: 'amount'}]
  });
  expect(complete('select * from sales wh')?.options.map(option => option.label)).toContain('where');
});

test('quotes a column only where SQL must read it quoted, or the author began a quote', () => {
  const source = 'select s."quote" from sales s';
  const offset = source.indexOf('quote') + 'quote'.length;
  expect(complete(source, 'automatic', offset)).toMatchObject({
    from: source.indexOf('"'),
    to: offset + 1,
    options: [{label: 'quote"column', apply: '"quote""column"'}]
  });
  expect(complete('select s.or from sales s', 'automatic', 'select s.or'.length)?.options).toEqual([
    {label: 'order', type: 'property', detail: 'number', apply: '"order"'}
  ]);
});

test("quotes a column DuckDB won't read bare, and leaves one it reads as written", () => {
  const columns = ['left', 'join', 'between', 'grant'].map(
    name => ({name, type: 'number', hasBlank: false}) as const
  );
  const catalog = {...CATALOG, tables: [{...CATALOG.tables[0]!, columns}]};
  const source = 'select  from sales';
  const options = computeSqlCompletions(source, 'select '.length, 'explicit', catalog)?.options ?? [];

  expect(options.filter(option => option.type === 'property').map(option => option.apply)).toEqual([
    '"left"',
    '"join"',
    'between',
    'grant'
  ]);
});

test('keeps comment-separated qualifiers bound to their own table', () => {
  const source = 'select s./*keep*/ci from sales s join other.rows o on true';
  const offset = source.indexOf('ci') + 2;
  expect(complete(source, 'automatic', offset)?.options).toEqual([]);
  const quoted = 'select s./*keep*/"am" from sales s';
  const quotedOffset = quoted.indexOf('am') + 2;
  expect(complete(quoted, 'automatic', quotedOffset)).toMatchObject({
    from: quoted.indexOf('"'),
    to: quotedOffset + 1,
    options: [{label: 'amount', apply: '"amount"'}]
  });
});

test('deduplicates columns across mentioned tables', () => {
  const source = 'select a from sales s join other.rows o on s.amount = o.amount';
  const result = complete(source, 'automatic', 'select a'.length);
  expect(result?.options.filter(option => option.label === 'amount')).toHaveLength(1);
});

test('parameters include only known values and preserve dollar-prefixed insertion', () => {
  expect(complete('select $config.')?.options).toEqual([
    {label: '$config.limit', type: 'variable', detail: 'number'}
  ]);
  expect(complete('select $unknown.')?.options).toEqual([]);
});

test('suppresses automatic empty prefixes and strings and comments', () => {
  expect(complete('select ')).toBeUndefined();
  expect(complete('select ', 'explicit')?.options.map(option => option.label)).toContain('select');
  for (const source of ["select 'abc", 'select -- abc', 'select /* abc', 'select $tag$abc']) {
    expect(complete(source, 'explicit')).toBeUndefined();
  }
  expect(complete("select 'it''s' fr")?.options.map(option => option.label)).toContain('from');
  expect(complete('select "it\'s" fr')?.options.map(option => option.label)).toContain('from');
});

test('counts UTF-16 positions when completing after non-BMP text', () => {
  const source = "select '😀', am from sales";
  const offset = source.indexOf('am') + 2;
  expect(complete(source, 'automatic', offset)?.from).toBe(offset - 2);
});

/*
 * Helpers.
 */

function complete(source: string, trigger: 'automatic' | 'explicit' = 'automatic', offset = source.length) {
  return computeSqlCompletions(source, offset, trigger, CATALOG);
}
