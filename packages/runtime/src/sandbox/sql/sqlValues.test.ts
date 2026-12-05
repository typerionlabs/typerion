import {describe, expect, test} from 'vite-plus/test';

import {revivePickData} from '#/sandbox/pickValue.ts';
import {
  computeBinding,
  computeCategoryComparisonBinding,
  convertSqlRow,
  planSqlColumn,
  readInputColumns,
  rewriteSqlParameters,
  toInputRows
} from '#/sandbox/sql/sqlValues.ts';

/*
 * Tests.
 */

describe('SQL values', () => {
  test('decodes only declared nested BLOB values, preserving escaped backslashes as bytes', () => {
    const plans = [
      planSqlColumn('data', 'STRUCT(value BLOB[], label VARCHAR)'),
      planSqlColumn('plain', 'VARCHAR')
    ];
    const escaped = '\\x00\\x80\\xFF\\x5Cx20';
    const row = convertSqlRow(
      {data: JSON.stringify({value: [escaped, '', null], label: escaped}), plain: escaped},
      plans
    );
    expect(row).toEqual({
      data: {
        value: [Uint8Array.from([0, 128, 255, 92, 120, 50, 48]), new Uint8Array(), null],
        label: escaped
      },
      plain: escaped
    });
  });

  test('retains temporal kinds inside SQL lists and structs without interpreting ordinary strings', () => {
    const plans = [
      planSqlColumn('days', 'DATE[]'),
      planSqlColumn('moments', 'TIMESTAMP[]'),
      planSqlColumn(
        'entry',
        'STRUCT("a b" DATE, moment TIMESTAMP, clock TIME, label VARCHAR, constructor VARCHAR)'
      )
    ];
    const row = convertSqlRow(
      {
        days: '["2026-11-03",null]',
        moments: '["2026-11-03 00:00:00",null]',
        entry:
          '{"a b":"2026-11-03","moment":"2026-11-03 00:00:00","clock":"00:15:12.123456","label":"2026-11-03","constructor":"kept"}'
      },
      plans
    );
    expect(row).toEqual({
      days: [new Date('2026-11-03'), null],
      moments: [new Date('2026-11-03'), null],
      entry: {
        'a b': new Date('2026-11-03'),
        moment: new Date('2026-11-03'),
        clock: {__typerionTime: '00:15:12.123456'},
        label: '2026-11-03',
        constructor: 'kept'
      }
    });
  });

  test('retains every present SQL NULL key through JSON, including nested values', () => {
    const plans = [
      planSqlColumn('value', 'INTEGER'),
      planSqlColumn('items', 'INTEGER[]'),
      planSqlColumn('record', 'STRUCT(value INTEGER)')
    ];
    const row = convertSqlRow({value: null, items: '[1,null]', record: '{"value":null}'}, plans);
    expect(row).toEqual({value: null, items: [1, null], record: {value: null}});
    expect(JSON.parse(JSON.stringify(row))).toEqual(row);
  });

  test('binds registered chart picks as parameters without trusting lookalikes', () => {
    const range = revivePickData({
      kind: 'axis',
      axis: {kind: 'number', channel: 'x', title: 'Value', extent: [0, 20]},
      part: {kind: 'range', range: [2, 8], open: 'end'}
    });
    expect(computeBinding('picked', range)).toEqual({
      expression: `from_json(?, '["BIGINT"]')`,
      values: ['[2,8]']
    });
    expect(rewriteSqlParameters('select 4 between $cell.controls.pick', {'cell.controls.pick': range})).toBe(
      "select 4 between getvariable('cell.controls.pick')[1] and getvariable('cell.controls.pick')[2]"
    );
    expect(() => computeBinding('fake', {range: [2, 8], isPicked: true})).toThrow();
    const point = revivePickData({kind: 'point', isPicked: false, row: undefined, x: undefined});
    expect(computeBinding('point', point)).toEqual({expression: 'null', values: []});
  });

  test('binds chart categories with canonical comparisons while retaining raw lists', () => {
    const axis = {
      kind: 'category',
      channel: 'x',
      title: 'Value',
      categories: [1, 'other'],
      isOrdered: false
    } as const;
    const all = revivePickData({kind: 'axis', axis, part: {kind: 'all'}});
    const mixed = revivePickData({kind: 'axis', axis, part: {kind: 'categories', categories: [1, 'other']}});
    const numeric = revivePickData({kind: 'axis', axis, part: {kind: 'categories', categories: [1, 2]}});
    for (const pick of [all, mixed]) {
      expect(computeBinding('pick', pick).values).toEqual(['[1,"other"]']);
      expect(computeCategoryComparisonBinding(pick)).toBeDefined();
    }
    expect(computeBinding('pick', numeric)).toEqual({
      expression: `from_json(?, '["BIGINT"]')`,
      values: ['[1,2]']
    });
    expect(computeCategoryComparisonBinding(numeric)).toBeDefined();
    const empty = revivePickData({kind: 'axis', axis, part: {kind: 'categories', categories: []}});
    expect(computeCategoryComparisonBinding(empty)).toBeDefined();
    expect(computeCategoryComparisonBinding([1, 2])).toBeUndefined();
    expect(() => computeBinding('ordinary', [1, 'other'])).toThrow();
  });

  test('rewrites only authored parameters and binds scalar, list, range and quoted values as data', () => {
    const parameters = {'cell.controls.name': "a'); drop table x; --", 'cell.controls.years': [2000, 2020]};
    expect(
      rewriteSqlParameters(
        "select '$cell.fake.value' -- $cell.fake.value\nfrom cell.rows where name in $cell.controls.name and year between $cell.controls.years",
        parameters
      )
    ).toBe(
      "select '$cell.fake.value' -- $cell.fake.value\nfrom cell.rows where name in (getvariable('cell.controls.name')) and year between getvariable('cell.controls.years')[1] and getvariable('cell.controls.years')[2]"
    );
    expect(computeBinding('cell.controls.name', parameters['cell.controls.name'])).toEqual({
      expression: '?',
      values: [parameters['cell.controls.name']]
    });
    expect(computeBinding('cell.controls.years', [2000, 2020])).toEqual({
      expression: `from_json(?, '["BIGINT"]')`,
      values: ['[2000,2020]']
    });
    expect(rewriteSqlParameters('select 1 where x in $cell.controls.years', parameters)).toContain(
      '(select unnest('
    );
    expect(() => rewriteSqlParameters('select $cell.missing.value', {})).toThrow();
    expect(() => computeBinding('cell.bad.value', [1, 'x'])).toThrow();
  });

  test('keeps scalar BETWEEN bounds separate from the list range shortcut', () => {
    expect(
      rewriteSqlParameters('select 5 between $cell.bounds.low and $cell.bounds.high as inside', {
        'cell.bounds.low': 1,
        'cell.bounds.high': 10
      })
    ).toBe("select 5 between getvariable('cell.bounds.low') and getvariable('cell.bounds.high') as inside");
    expect(
      rewriteSqlParameters('select 5 between $cell.bounds.range as inside', {'cell.bounds.range': [1, 10]})
    ).toBe(
      "select 5 between getvariable('cell.bounds.range')[1] and getvariable('cell.bounds.range')[2] as inside"
    );
  });

  test('never rewrites parameters inside untagged or tagged dollar-quoted literals', () => {
    const source =
      'select $$prefix $cell.controls.value suffix$$ as plain, $tag$prefix $cell.controls.value suffix$tag$ as tagged, $cell.controls.value as value';
    expect(rewriteSqlParameters(source, {'cell.controls.value': 7})).toBe(
      "select $$prefix $cell.controls.value suffix$$ as plain, $tag$prefix $cell.controls.value suffix$tag$ as tagged, getvariable('cell.controls.value') as value"
    );
    expect(
      rewriteSqlParameters('select $$ $cell.missing.value $$, $tag$ $cell.missing.value $tag$', {})
    ).toBe('select $$ $cell.missing.value $$, $tag$ $cell.missing.value $tag$');
  });

  test('preserves dates, booleans, JSON and blanks, including typed empty inputs', () => {
    const columns = readInputColumns(
      [{date: new Date('2024-01-01'), ok: false, data: {x: 1}, blank: undefined}],
      'cell.input'
    );
    expect(columns.map(column => column.type)).toEqual(['TIMESTAMP', 'BOOLEAN', 'JSON', 'VARCHAR']);
    expect(toInputRows([{date: new Date('2024-01-01'), ok: false, data: {x: 1}}], columns)).toEqual([
      {date: '2024-01-01T00:00:00.000Z', ok: false, data: {x: 1}, blank: null}
    ]);
    const empty = Object.assign([], {columnTypes: [{name: 'count', type: 'number', hasBlank: false}]});
    expect(readInputColumns(empty, 'cell.empty')).toEqual([{name: 'count', type: 'DOUBLE'}]);
    expect(() => readInputColumns([], 'cell.unknown')).toThrow('no rows or declared columns');
    const plans = [
      planSqlColumn('date', 'TIMESTAMP'),
      planSqlColumn('ok', 'BOOLEAN'),
      planSqlColumn('data', 'STRUCT(x INTEGER)'),
      planSqlColumn('count', 'BIGINT')
    ];
    expect(convertSqlRow({date: 1704067200000, ok: false, data: '{"x":1}', count: null}, plans)).toEqual({
      date: new Date('2024-01-01'),
      ok: false,
      data: {x: 1},
      count: null
    });
  });

  test('retains native String coercion for symbols and functions in direct TypeScript VARCHAR inputs', () => {
    const callback = () => 'called';
    const rows = [
      {value: 'text'},
      {value: Symbol('x')},
      {value: callback},
      {value: {nested: 1}},
      {value: true},
      {value: 12}
    ];
    const columns = readInputColumns(rows, 'cell.direct');
    expect(columns).toEqual([{name: 'value', type: 'VARCHAR'}]);
    expect(toInputRows(rows, columns)).toEqual([
      {value: 'text'},
      {value: 'Symbol(x)'},
      {value: String(callback)},
      {value: '{"nested":1}'},
      {value: 'true'},
      {value: '12'}
    ]);
  });

  test('preserves exact bigint bindings and rejects ranges or mixtures that cannot retain integers', () => {
    expect(computeBinding('ids', [9007199254740993n, 9007199254740995n])).toEqual({
      expression: `from_json(?, '["BIGINT"]')`,
      values: ['["9007199254740993","9007199254740995"]']
    });
    expect(computeBinding('ids', [1, 9223372036854775808n])).toEqual({
      expression: `from_json(?, '["HUGEINT"]')`,
      values: ['[1,"9223372036854775808"]']
    });
    expect(computeBinding('id', 9223372036854775808n)).toEqual({
      expression: '?::hugeint',
      values: ['9223372036854775808']
    });
    expect(computeBinding('fractions', [1n, 1.5])).toEqual({
      expression: `from_json(?, '["DOUBLE"]')`,
      values: ['["1",1.5]']
    });
    expect(() => computeBinding('ids', [1n << 127n])).toThrow();
    expect(() => computeBinding('id', -(1n << 127n) - 1n)).toThrow();
    expect(() => computeBinding('mixed', [9007199254740993n, 1.5])).toThrow();
  });

  test('infers populated integer input columns separately from declared empty and all-null numeric columns', () => {
    const rows = [
      {id: 3, huge: 9223372036854775808n, fraction: 1.5, mixed: 2n},
      {id: 5, huge: 9223372036854775809n, fraction: 2, mixed: 3}
    ];
    const columns = readInputColumns(rows, 'cell.integers');
    expect(columns.map(column => column.type)).toEqual(['BIGINT', 'HUGEINT', 'DOUBLE', 'BIGINT']);
    expect(toInputRows(rows, columns)).toEqual([
      {id: 3, huge: '9223372036854775808', fraction: 1.5, mixed: '2'},
      {id: 5, huge: '9223372036854775809', fraction: 2, mixed: 3}
    ]);
    const blank = Object.assign([{id: null}], {columnTypes: [{name: 'id', type: 'number', hasBlank: true}]});
    expect(readInputColumns(blank, 'cell.blank')).toEqual([{name: 'id', type: 'DOUBLE'}]);
    expect(() => readInputColumns([{id: 9007199254740993n}, {id: 1.5}], 'cell.mixed')).toThrow();
    expect(readInputColumns([{id: 9007199254740993n}, {id: 'other'}], 'cell.mixed')).toEqual([
      {name: 'id', type: 'VARCHAR'}
    ]);
    expect(toInputRows([{id: 9007199254740993n}], [{name: 'id', type: 'VARCHAR'}])).toEqual([
      {id: '9007199254740993'}
    ]);
  });
});
