import {AsyncDuckDBConnection} from '@duckdb/duckdb-wasm';
import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createDataFiles} from '#/sandbox/dataFiles.ts';
import type {DataFileReader, DataFiles} from '#/sandbox/dataFiles.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import {createSqlRunner} from '#/sandbox/sql/sqlRunner.ts';
import type {SqlRunner} from '#/sandbox/sql/sqlRunner.ts';
import {categoryComparisonName, quoteSqlText} from '#/sandbox/sql/sqlValues.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData} from '#/sandbox/tables.ts';
import {createTableSelections} from '#/sandbox/tableSelection.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const SQL_TIMEOUT_MS = 90_000;

/** A query a browser can't hold, which a test stands in for with this word, since a real one takes 3 GB. */
const HEAVY_MARKER = 'heavy-query';

/** What DuckDB 1.32.0 says when an allocation fails. */
const DUCKDB_OUT_OF_MEMORY =
  "Out of Memory Error: failed to allocate data of size 2.0 GiB (1.9 GiB/3.1 GiB used)\nPossible solutions:\n* Reducing the number of threads (SET threads=X)\n* Disabling insertion-order preservation (SET preserve_insertion_order=false)\n* Increasing the memory limit (SET memory_limit='4GB')";
const runners: SqlRunner[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const runner of runners.splice(0)) {
    runner.dispose();
  }
  vi.unstubAllGlobals();
});

afterEach(() => vi.restoreAllMocks());

describe('SQL with the checked DuckDB engine', () => {
  test(
    'starts loading the engine when warmed, before any query, behind other engines',
    async () => {
      const fetches = vi.spyOn(globalThis, 'fetch');
      start().warm();
      await vi.waitFor(() =>
        expect(
          fetches.mock.calls.find(([url]) => String(url).endsWith('/duckdb-eh.wasm'))?.[1]
        ).toMatchObject({priority: 'low'})
      );
    },
    SQL_TIMEOUT_MS
  );

  test(
    'compares column names with DuckDB ASCII rules without merging Unicode names',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const rows = await runner.run('select 1 as "Ä", 2 as "ä"', {}, {}, signal);
      expect([...rows]).toEqual([{Ä: 1, ä: 2}]);
      await expect(runner.run('select 1 as "X", 2 as "x"', {}, {}, signal)).rejects.toThrow('`x`');
    },
    SQL_TIMEOUT_MS
  );

  test(
    'preserves every byte through BLOB parameters, lists, table columns and nested results',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const bytes = Uint8Array.from({length: 256}, (_, index) => index);
      const rows = await runner.run(
        'select value, $cell.input.value as parameter, $cell.input.values[1] as item, [value] as nested from cell.input',
        {'cell.input': [{value: bytes}]},
        {'cell.input.value': bytes, 'cell.input.values': [bytes]},
        signal
      );
      expect([...rows]).toEqual([{value: bytes, parameter: bytes, item: bytes, nested: [bytes]}]);
      expect(readTableColumns(rows)).toEqual([
        {name: 'value', type: 'bytes', hasBlank: false},
        {name: 'parameter', type: 'bytes', hasBlank: false},
        {name: 'item', type: 'bytes', hasBlank: false},
        {name: 'nested', type: 'other', hasBlank: false}
      ]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'rejects extension commands even after a valid leading query',
    async () => {
      await expect(
        start().run('select 1 as ready; LOAD json', {}, {}, new AbortController().signal)
      ).rejects.toThrow(
        "SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
      );
    },
    SQL_TIMEOUT_MS
  );

  test(
    "says SQL ran out of memory in place of DuckDB's settings, and keeps its other errors",
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const send = vi.spyOn(AsyncDuckDBConnection.prototype, 'send');
      send.mockRestore();
      vi.spyOn(AsyncDuckDBConnection.prototype, 'send').mockImplementation(function (
        this: AsyncDuckDBConnection,
        source: string
      ) {
        if (source.includes(HEAVY_MARKER)) {
          return Promise.reject(new Error(DUCKDB_OUT_OF_MEMORY));
        }
        return send.call(this, source);
      });
      await expect(runner.run(`select '${HEAVY_MARKER}' as heavy`, {}, {}, signal)).rejects.toThrow(
        /^SQL ran out of memory: a browser gives it 3 GB at most\. Narrow the query, such as with a where or a limit\.$/
      );
      await expect(runner.run('select * from cell.absent', {}, {}, signal)).rejects.toThrow('has no data');
    },
    SQL_TIMEOUT_MS
  );

  test(
    'queries typed rows and bound values, preserves result values, and recovers after bad SQL',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const tables = {
        'cell.data': [
          {
            name: "a'); drop table data; --",
            count: 1,
            day: new Date('2024-01-01'),
            ok: true,
            data: {x: [1, 2]}
          },
          {name: 'second', count: 2, day: new Date('2024-02-01'), ok: false, data: {x: []}}
        ]
      };
      const rows = await runner.run(
        'select * from cell.data where name = $cell.controls.name',
        tables,
        {'cell.controls.name': "a'); drop table data; --"},
        signal
      );
      expect([...rows]).toEqual([tables['cell.data'][0]]);
      expect(Object.keys(rows)).toEqual(['0']);
      expect(
        (await runner.run("select getvariable('cell.controls.name') as leftover", {}, {}, signal))[0]
      ).toEqual({leftover: null});
      const next = await runner.run(
        'select count(*) as count from cell.data where count in $cell.controls.counts',
        tables,
        {'cell.controls.counts': [1, 2]},
        signal
      );
      expect(next[0]).toEqual({count: 2});
      await expect(runner.run('select broken syntax from', {}, {}, signal)).rejects.toThrow();
      await expect(runner.run('select * from cell.absent', {}, {}, signal)).rejects.toThrow('has no data');
      expect((await runner.run('select 42 as answer', {}, {}, signal))[0]).toEqual({answer: 42});
      const empty = Object.assign([], {columnTypes: [{name: 'value', type: 'number', hasBlank: false}]});
      const emptyResult = await runner.run(
        'select value + 1 as next from cell.empty',
        {'cell.empty': empty},
        {},
        signal
      );
      expect([...emptyResult]).toEqual([]);
      const emptyPick = revivePickData({
        kind: 'points',
        rows: attachTableColumns([], [{name: 'value', type: 'number', hasBlank: false}])
      });
      expect([
        ...(await runner.run('select value from cell.picked', {'cell.picked': emptyPick}, {}, signal))
      ]).toEqual([]);
      expect(
        (
          await runner.run(
            'select count(*) as count from cell.empty',
            {'cell.empty': emptyResult},
            {},
            signal
          )
        )[0]
      ).toEqual({count: 0});
      const sourceRows = [{id: 1, day: new Date('2024-01-01')}];
      const selection = createTableSelections(() => undefined).bind(
        'source',
        computeTableData(sourceRows).data,
        sourceRows,
        {mode: 'many', key: 'id'}
      );
      const picked = selection.value.get();
      expect(
        (await runner.run('select id, day from cell.picked', {'cell.picked': picked}, {}, signal)).length
      ).toBe(0);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'keeps integer table arithmetic and binds bigint lists without rounding their values',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const divided = await runner.run(
        'select id // 2 as half from cell.input order by id',
        {'cell.input': [{id: 3}, {id: 5}]},
        {},
        signal
      );
      expect([...divided]).toEqual([{half: 1}, {half: 2}]);
      const exact = await runner.run(
        'select cast($cell.controls.ids[1] as varchar) as first_id, cast($cell.controls.ids[2] as varchar) as second_id, array_length($cell.controls.ids) as count',
        {},
        {'cell.controls.ids': [9007199254740993n, 9007199254740995n]},
        signal
      );
      expect(exact[0]).toEqual({first_id: '9007199254740993', second_id: '9007199254740995', count: 2});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'matches mixed chart categories against text columns',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {
        kind: 'category',
        channel: 'x',
        title: 'Value',
        categories: [1, 'other'],
        isOrdered: false
      } as const;
      for (const part of [{kind: 'all'}, {kind: 'categories', categories: [1, 'other']}] as const) {
        const pick = revivePickData({kind: 'axis', axis, part});
        const rows = await runner.run(
          'select value from cell.data where value in $cell.picks.category order by value',
          {'cell.data': [{value: '1'}, {value: 'other'}, {value: '2'}]},
          {'cell.picks.category': pick},
          signal
        );
        expect([...rows]).toEqual([{value: '1'}, {value: 'other'}]);
      }
      const pick = revivePickData({kind: 'axis', axis, part: {kind: 'all'}});
      const parameters = {'cell.picks.category': pick};
      const types = await runner.run(
        `select 1::integer in $cell.picks.category as integer_match,
          1.0::double in $cell.picks.category as double_match,
          'other'::varchar in $cell.picks.category as text_match,
          true::boolean in $cell.picks.category as boolean_match,
          $cell.picks.category as selected`,
        {},
        parameters,
        signal
      );
      expect(types[0]).toEqual({
        integer_match: true,
        double_match: true,
        text_match: true,
        boolean_match: false,
        selected: [1, 'other']
      });
      const object = await runner.run("select {'num': 1} as authored", {}, {}, signal);
      expect(object[0]).toEqual({authored: {num: 1}});
      const projections = await runner.run(
        `select $cell.picks.category[1] as first, $cell.picks.category[2] as second,
          array_length(coalesce($cell.picks.category, $cell.picks.category)) as count,
          {'nested': $cell.picks.category, 'authored': {'num': 1}} as wrapped`,
        {},
        parameters,
        signal
      );
      expect(projections[0]).toEqual({
        first: 1,
        second: 'other',
        count: 2,
        wrapped: {nested: [1, 'other'], authored: {num: 1}}
      });
      const unnested = await runner.run(
        'select unnest($cell.picks.category) as item',
        {},
        parameters,
        signal
      );
      expect([...unnested]).toEqual([{item: 1}, {item: 'other'}]);
      const withFlag = revivePickData({
        kind: 'axis',
        axis: {kind: 'category', channel: 'x', title: 'Value', categories: [1, 'true'], isOrdered: false},
        part: {kind: 'all'}
      });
      const flags = await runner.run(
        'select true in $cell.picks.category as yes, false in $cell.picks.category as no',
        {},
        {'cell.picks.category': withFlag},
        signal
      );
      expect(flags[0]).toEqual({yes: true, no: false});
      const stringFlag = revivePickData({
        kind: 'axis',
        axis: {
          kind: 'category',
          channel: 'x',
          title: 'Value',
          categories: ['true', 'other'],
          isOrdered: false
        },
        part: {kind: 'all'}
      });
      const booleanRows = await runner.run(
        'select true in $cell.picks.category as yes, false in $cell.picks.category as no',
        {},
        {'cell.picks.category': stringFlag},
        signal
      );
      expect(booleanRows[0]).toEqual({yes: true, no: false});
      await runner.run('select 1; create sequence category_refusal_seq start 1', {}, {}, signal);
      for (const [index, update] of [
        'update cell.data set value = value + 10 where value in $cell.picks.category',
        'update cell.data set value = array_length($cell.picks.category)'
      ].entries()) {
        await expect(
          runner.run(
            `select value from cell.data; select nextval('category_refusal_seq'); ${update}`,
            {'cell.data': [{value: 1}, {value: 2}]},
            parameters,
            signal
          )
        ).rejects.toThrow();
        const after = await runner.run("select nextval('category_refusal_seq') as value", {}, {}, signal);
        expect(after[0]).toEqual({value: index + 1});
      }
      const retired = await runner.run(
        `select getvariable(${quoteSqlText(categoryComparisonName('cell.picks.category', parameters))}) as private_value`,
        {},
        {},
        signal
      );
      expect(retired[0]).toEqual({private_value: null});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'compares category picks to exact integers without rounding adjacent bigint values',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {
        kind: 'category',
        channel: 'x',
        title: 'Value',
        categories: [9007199254740992, 1, 1.5, 'other'],
        isOrdered: false
      } as const;
      const pick = revivePickData({kind: 'axis', axis, part: {kind: 'all'}});
      const parameters = {'cell.picks.category': pick};
      const rows = await runner.run(
        `select cast(value as varchar) as value,
          value in $cell.picks.category as included,
          value not in $cell.picks.category as excluded
         from (values (1::bigint), (2::bigint), (9007199254740992::bigint),
           (9007199254740993::bigint)) as input(value)
         order by value`,
        {},
        parameters,
        signal
      );
      expect([...rows]).toEqual([
        {value: '1', included: true, excluded: false},
        {value: '2', included: false, excluded: true},
        {value: '9007199254740992', included: true, excluded: false},
        {value: '9007199254740993', included: false, excluded: true}
      ]);
      const floats = await runner.run(
        `select 1.0::double in $cell.picks.category as integer,
          1.5::double in $cell.picks.category as fractional,
          2.5::double not in $cell.picks.category as absent,
          null::integer in $cell.picks.category as null_in,
          null::integer not in $cell.picks.category as null_not_in`,
        {},
        parameters,
        signal
      );
      expect(floats[0]).toEqual({
        integer: true,
        fractional: true,
        absent: true,
        null_in: null,
        null_not_in: null
      });
      const minimum = '-170141183460469231731687303715884105728';
      const maximum = '170141183460469231731687303715884105727';
      const wide = revivePickData({
        kind: 'axis',
        axis: {...axis, categories: [minimum, maximum]},
        part: {kind: 'all'}
      });
      const wideResult = await runner.run(
        `select cast(value as varchar) as value, value in $cell.pick as included,
          value not in $cell.pick as excluded
         from (values (${quoteSqlText(minimum)}::hugeint),
           (${quoteSqlText(maximum)}::hugeint)) input(value) order by value`,
        {},
        {'cell.pick': wide},
        signal
      );
      expect([...wideResult]).toEqual([
        {value: minimum, included: true, excluded: false},
        {value: maximum, included: true, excluded: false}
      ]);
      const empty = revivePickData({kind: 'axis', axis, part: {kind: 'categories', categories: []}});
      const emptyResult = await runner.run(
        'select 1 in $cell.picks.category as included, 1 not in $cell.picks.category as excluded',
        {},
        {'cell.picks.category': empty},
        signal
      );
      expect(emptyResult[0]).toEqual({included: false, excluded: true});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'compares decimal categories without rounding',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const pick = revivePickData({
        kind: 'axis',
        axis: {
          kind: 'category',
          channel: 'x',
          title: 'Value',
          categories: [9007199254740992, 1.5, '9007199254740993', 'other'],
          isOrdered: false
        },
        part: {kind: 'all'}
      });
      const parameters = {'cell.pick': pick};
      const result = await runner.run(
        `select
          9007199254740992::decimal(38,0) in $cell.pick as exact_integer,
          9007199254740993::decimal(38,0) in $cell.pick as exact_text_integer,
          9007199254740994::decimal(38,0) not in $cell.pick as adjacent_integer,
          9007199254740992.00::decimal(38,2) in $cell.pick as exact_scaled,
          9007199254740993.00::decimal(38,2) in $cell.pick as exact_text_scaled,
          9007199254740994.00::decimal(38,2) not in $cell.pick as adjacent_scaled,
          1.5::decimal(3,1) in $cell.pick as fractional,
          1.50::decimal(38,2) in $cell.pick as fractional_scaled,
          1.5000::decimal(38,4) in $cell.pick as fractional_more_scale,
          1.51::decimal(38,2) not in $cell.pick as other_fraction`,
        {},
        parameters,
        signal
      );
      expect(result[0]).toEqual({
        exact_integer: true,
        exact_text_integer: true,
        adjacent_integer: true,
        exact_scaled: true,
        exact_text_scaled: true,
        adjacent_scaled: true,
        fractional: true,
        fractional_scaled: true,
        fractional_more_scale: true,
        other_fraction: true
      });
      const numericOnly = revivePickData({
        kind: 'axis',
        axis: {
          kind: 'category',
          channel: 'x',
          title: 'Value',
          categories: [9007199254740992],
          isOrdered: false
        },
        part: {kind: 'all'}
      });
      const adjacent = await runner.run(
        `select 9007199254740993::decimal(38,0) not in $cell.pick as integer,
          9007199254740993.00::decimal(38,2) not in $cell.pick as scaled`,
        {},
        {'cell.pick': numericOnly},
        signal
      );
      expect(adjacent[0]).toEqual({integer: true, scaled: true});
      expect((await runner.run('select 42 as answer', {}, {}, signal))[0]).toEqual({answer: 42});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'compares numeric and empty chart categories without coercing booleans',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {
        kind: 'category',
        channel: 'x',
        title: 'Value',
        categories: [1],
        isOrdered: false
      } as const;
      for (const categories of [[1], []]) {
        const pick = revivePickData({kind: 'axis', axis, part: {kind: 'categories', categories}});
        const rows = await runner.run(
          `select 1::integer in $cell.pick as numeric_match,
            '1'::varchar in $cell.pick as text_match,
            true::boolean in $cell.pick as boolean_match,
            false::boolean in $cell.pick as false_match,
            1::integer not in $cell.pick as numeric_excluded,
            '1'::varchar not in $cell.pick as text_excluded,
            true::boolean not in $cell.pick as boolean_excluded,
            $cell.pick as selected`,
          {},
          {'cell.pick': pick},
          signal
        );
        expect(rows[0]).toEqual({
          numeric_match: categories.length > 0,
          text_match: categories.length > 0,
          boolean_match: false,
          false_match: false,
          numeric_excluded: categories.length === 0,
          text_excluded: categories.length === 0,
          boolean_excluded: true,
          selected: categories
        });
      }
    },
    SQL_TIMEOUT_MS
  );

  test(
    'keeps supplied parameters separate from private category comparisons',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const pick = revivePickData({
        kind: 'axis',
        axis: {kind: 'category', channel: 'x', title: 'Value', categories: ['one'], isOrdered: false},
        part: {kind: 'all'}
      });
      for (const name of [
        '__typerion_chart_categories_0___',
        '__typerion_chart_categories_0_0',
        '__TYPERION_CHART_CATEGORIES_0_0'
      ]) {
        const rows = await runner.run(
          `select 'one' in $cell.pick as kept, 'other' not in $cell.pick as excluded, getvariable(${quoteSqlText(name)}) as supplied`,
          {},
          {'cell.pick': pick, [name]: 42},
          signal
        );
        expect(rows[0]).toEqual({kept: true, excluded: true, supplied: 42});
      }
    },
    SQL_TIMEOUT_MS
  );

  test(
    'preserves open chart bounds with expressions and NOT BETWEEN',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]} as const;
      const startOpen = revivePickData({
        kind: 'axis',
        axis,
        part: {kind: 'range', range: [2, 8], open: 'start'}
      });
      const endOpen = revivePickData({kind: 'axis', axis, part: {kind: 'range', range: [2, 8], open: 'end'}});
      const rows = await runner.run(
        'select n, (n + 1)::double between $cell.picks.start_open as a, (n + 1)::double not between $cell.picks.end_open as b from cell.data order by n',
        {'cell.data': [{n: 1}, {n: 2}, {n: 7}, {n: 8}]},
        {'cell.picks.start_open': startOpen, 'cell.picks.end_open': endOpen},
        signal
      );
      expect([...rows]).toEqual([
        {n: 1, a: false, b: false},
        {n: 2, a: true, b: false},
        {n: 7, a: true, b: true},
        {n: 8, a: false, b: true}
      ]);
      const exact = await runner.run(
        `select 9007199254740993::varchar as exact, '__typerion_json_number_123' as literal,
          3 between $cell.picks.end_open as inside`,
        {},
        {'cell.picks.end_open': endOpen},
        signal
      );
      expect(exact[0]).toEqual({
        exact: '9007199254740993',
        literal: '__typerion_json_number_123',
        inside: true
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'rewrites open bounds without changing literals or exact numbers',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]} as const;
      const pick = revivePickData({kind: 'axis', axis, part: {kind: 'range', range: [2, 8], open: 'end'}});
      const parameters = {'cell.picks.range': pick};
      const longLiteral = `__typerion_json_number_${'_'.repeat(4096)}__typerion_json_number_0_`;
      const escaped = 'hello"__typerion_json_number_123';
      const constants = Array.from({length: 1000}, (_, index) => String(index)).join(',');
      const result = await runner.run(
        `select value, '${escaped}' as escaped, '${longLiteral}' as literal,
          array_length([${constants}]) as count,
          9007199254740993::varchar as integer_value,
          123456789012345.6789::varchar as decimal_value
         from cell.data where value between $cell.picks.range order by value`,
        {'cell.data': [{value: 2}, {value: 8}]},
        parameters,
        signal
      );
      expect([...result]).toEqual([
        {
          value: 2,
          escaped,
          literal: longLiteral,
          count: 1000,
          integer_value: '9007199254740993',
          decimal_value: '123456789012345.6789'
        }
      ]);
      await expect(
        runner.run(
          'select value from cell.data; update cell.data set value = 0 where value between $cell.picks.range',
          {'cell.data': [{value: 3}]},
          parameters,
          signal
        )
      ).rejects.toThrow();
    },
    SQL_TIMEOUT_MS
  );

  test(
    'refuses chart picks in cells with data-changing statements before executing any authored statement',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const numericAxis = {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]} as const;
      const numeric = {
        kind: 'axis',
        axis: numericAxis,
        part: {kind: 'range', range: [2, 8]}
      } as const;
      const cases = [
        {
          pick: revivePickData(numeric),
          update: 'update cell.data set value = 0 where value between $cell.pick'
        },
        {
          pick: revivePickData({
            kind: 'axis',
            axis: {kind: 'time', channel: 'x', title: 'Time', extent: [0, 10000], isDays: false},
            part: {kind: 'range', range: [1000, 8000]}
          }),
          update: "update cell.data set value = 0 where timestamp '1970-01-01 00:00:03' between $cell.pick"
        },
        {
          pick: revivePickData({
            kind: 'axis',
            axis: {kind: 'category', channel: 'x', title: 'Value', categories: [3], isOrdered: false},
            part: {kind: 'all'}
          }),
          update: 'update cell.data set value = 0 where value in $cell.pick'
        },
        {
          pick: revivePickData({kind: 'xy', x: numeric, y: numeric}),
          update: 'update cell.data set value = 0 where $cell.pick is not null'
        },
        {
          pick: revivePickData({kind: 'point', isPicked: true, row: {value: 3}, x: 3}),
          update: 'update cell.data set value = $cell.pick'
        },
        {
          pick: revivePickData({
            kind: 'axis',
            axis: numericAxis,
            part: {kind: 'range', range: [2, 8], open: 'end'}
          }),
          update: 'update cell.data set value = 0 where value between $cell.pick'
        }
      ];
      await runner.run('select 1; create sequence pick_refusal_seq start 1', {}, {}, signal);
      for (const [index, entry] of cases.entries()) {
        const result = await runner
          .run(
            `select 1; select nextval('pick_refusal_seq'); ${entry.update}`,
            {'cell.data': [{value: 3}]},
            {'cell.pick': entry.pick},
            signal
          )
          .catch((error: unknown) => error);
        expect(result).toBeInstanceOf(Error);
        expect((result as Error).message).toMatch(/select/i);
        expect((result as Error).message).toMatch(/own\s+cell/i);
        const after = await runner.run("select nextval('pick_refusal_seq') as value", {}, {}, signal);
        expect(after[0]).toEqual({value: index + 1});
      }
      const points = revivePickData({kind: 'points', rows: [{value: 3}]});
      const result = await runner
        .run(
          `select 1; select nextval('pick_refusal_seq');
           update cell.data set value = (select max(p.value) from "CELL"."PICKED" as p)`,
          {'cell.data': [{value: 3}], 'cell.picked': points},
          {},
          signal
        )
        .catch((error: unknown) => error);
      expect(result).toBeInstanceOf(Error);
      expect((result as Error).message).toMatch(/select/i);
      expect((result as Error).message).toMatch(/own\s+cell/i);
      expect((await runner.run("select nextval('pick_refusal_seq') as value", {}, {}, signal))[0]).toEqual({
        value: cases.length + 1
      });
      for (const entry of [
        {
          sql: 'select value from cell.data where value between $cell.pick; update cell.data set value = value + 1',
          tables: {'cell.data': [{value: 3}]},
          parameters: {'cell.pick': revivePickData(numeric)}
        },
        {
          sql: 'select value from cell.data; update cell.data set value = value + 1',
          tables: {'cell.data': [{value: 3}], 'cell.picked': points},
          parameters: {}
        },
        {
          sql: 'select value from cell.data; update cell.data set value = value + 1',
          tables: {'cell.data': [{value: 3}]},
          parameters: {'cell.pick': revivePickData(numeric)}
        }
      ]) {
        const refusal = await runner
          .run(entry.sql, entry.tables, entry.parameters, signal)
          .catch((error: unknown) => error);
        expect(refusal).toBeInstanceOf(Error);
        expect((refusal as Error).message).toMatch(/select/i);
        expect((refusal as Error).message).toMatch(/own\s+cell/i);
      }
      const allowed = await runner.run(
        'select value from cell.data; update cell.data set value = value + 1',
        {'cell.data': [{value: 3}]},
        {},
        signal
      );
      expect([...allowed]).toEqual([{value: 4}]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'an authored serializer macro cannot admit data-changing pick scripts',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run('select 1; create sequence macro_pick_seq start 1', {}, {}, signal);
      await runner.run(
        `select 1; create macro json_serialize_sql(source) as '{"error":false}'`,
        {},
        {},
        signal
      );
      const pick = revivePickData({
        kind: 'axis',
        axis: {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]},
        part: {kind: 'range', range: [2, 8]}
      });
      await expect(
        runner.run(
          "select value from cell.data; select nextval('macro_pick_seq'); delete from cell.data",
          {'cell.data': [{value: 3}]},
          {'cell.pick': pick},
          signal
        )
      ).rejects.toThrow(/SELECT/);
      expect((await runner.run("select nextval('macro_pick_seq') as value", {}, {}, signal))[0]).toEqual({
        value: 1
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'an authored deserializer macro cannot replace a pick query with data-changing SQL',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run(
        "select 1; create macro json_deserialize_sql(source) as 'select value from cell.data; delete from cell.data'",
        {},
        {},
        signal
      );
      const pick = revivePickData({
        kind: 'axis',
        axis: {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]},
        part: {kind: 'range', range: [2, 8], open: 'end'}
      });
      const rows = await runner.run(
        'select value from cell.data where value between $cell.pick',
        {'cell.data': [{value: 3}]},
        {'cell.pick': pick},
        signal
      );
      expect([...rows]).toEqual([{value: 3}]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'evaluates volatile inputs once for open and negated bounds',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const axis = {kind: 'number', channel: 'x', title: 'x', extent: [0, 10]} as const;
      const pick = revivePickData({kind: 'axis', axis, part: {kind: 'range', range: [2, 8], open: 'end'}});
      await runner.run('select 1 as value; create sequence open_pick_seq start 2', {}, {}, signal);
      const rows = await runner.run(
        "select nextval('open_pick_seq') not between $cell.picks.range as outside",
        {},
        {'cell.picks.range': pick},
        signal
      );
      expect(rows[0]).toEqual({outside: false});
      expect((await runner.run("select nextval('open_pick_seq') as value", {}, {}, signal))[0]).toEqual({
        value: 3
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'binds ASCII-case aliases of each logical table only once',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const rows = [{id: 1}, {id: 2}];
      const joined = await runner.run(
        'select a.id from cell.data a join CELL.DATA b on a.id = b.id order by a.id',
        {'cell.data': rows, 'CELL.DATA': rows},
        {},
        signal
      );
      expect([...joined]).toEqual(rows);
      const exported = await runner.run(
        'select a.id from cell.main.data a join CELL.MAIN.DATA b on a.id = b.id order by a.id',
        {'cell.main.data': rows, 'CELL.MAIN.DATA': rows},
        {},
        signal
      );
      expect([...exported]).toEqual(rows);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'keeps root data separate from a main cell export and preserves qualified column references',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const tables = {
        'cell.data': [{id: 1, root: 'root data'}],
        'cell.main.data': [{id: 1, exported: 'main export'}]
      };
      expect(
        (
          await runner.run(
            'select a.root, b.exported from cell.data a join cell.main.data b on a.id = b.id',
            tables,
            {},
            signal
          )
        )[0]
      ).toEqual({root: 'root data', exported: 'main export'});
      expect(
        (
          await runner.run(
            'select cell.data.root, cell.main.data.exported from cell.data cross join cell.main.data',
            tables,
            {},
            signal
          )
        )[0]
      ).toEqual({root: 'root data', exported: 'main export'});
      expect(
        (await runner.run('select cell.data.root as value from cell.data', tables, {}, signal))[0]
      ).toEqual({value: 'root data'});
      expect(
        (
          await runner.run(
            `select 'é🙂' as unicode, CELL.MAIN.DATA.exported as "cell.main.data.exported",
              'cell.main.data.exported' as literal, $$cell.main.data.exported$$ as dollar
             from cell.main.data`,
            tables,
            {},
            signal
          )
        )[0]
      ).toEqual({
        unicode: 'é🙂',
        'cell.main.data.exported': 'main export',
        literal: 'cell.main.data.exported',
        dollar: 'cell.main.data.exported'
      });
    },
    SQL_TIMEOUT_MS
  );

  test.each(['native', 'collision'] as const)(
    'leaves alias, struct, CTE and correlated scope resolution to DuckDB with %s table paths',
    async mode => {
      const runner = start();
      const signal = new AbortController().signal;
      const tables = {
        'cell.data': [{id: 1}],
        ...(mode === 'collision' ? {'cell.main.data': [{id: 9}]} : {})
      };
      const queries = [
        [
          "select cell.data.id as value from (select {'id': 2} as data) as cell cross join cell.data as src",
          2
        ],
        [
          "with cell as (select {'id': 3} as data) select cell.data.id as value from cell cross join cell.data as src",
          3
        ],
        [
          "select (select cell.data.id + src.id) as value from (select {'id': 4} as data) as cell cross join cell.data as src",
          5
        ]
      ] as const;
      for (const [source, value] of queries) {
        expect((await runner.run(source, tables, {}, signal))[0]).toEqual({value});
      }
    },
    SQL_TIMEOUT_MS
  );

  test.each(['native', 'collision'] as const)(
    'executes appended UPDATE, INSERT and DELETE on original %s root and export paths',
    async mode => {
      const runner = start();
      const signal = new AbortController().signal;
      const target = mode === 'collision' ? 'cell.main.data' : 'cell.source.rows';
      const tables = {'cell.data': [{id: 10}], [target]: [{id: 1}]};
      const rows = await runner.run(
        `select id, (select max(id) from cell.data) as root_id from ${target} order by id;
         update ${target} set id = 2;
         insert into ${target} values (3), (4);
         delete from ${target} where id = 4;
         update cell.data set id = 11;
         insert into cell.data values (12);
         delete from cell.data where id = 12`,
        tables,
        {},
        signal
      );
      expect([...rows]).toEqual([
        {id: 2, root_id: 11},
        {id: 3, root_id: 11}
      ]);
    },
    SQL_TIMEOUT_MS
  );

  test.each(['implicit', 'explicit', 'prior-cell'] as const)(
    'preserves the default database/schema and restores the exact %s search path after a collision',
    async configuration => {
      const runner = start();
      const signal = new AbortController().signal;
      if (configuration !== 'implicit') {
        await runner.run(
          configuration === 'explicit'
            ? "select 0 as value; create schema search_context; set search_path = 'search_context,main'"
            : "select 0 as value; set search_path = 'main,cell.main'",
          {},
          {},
          signal
        );
      }
      const context =
        "current_setting('search_path') as path, current_database() as database_name, current_schema() as schema_name";
      const before = (await runner.run(`select ${context}`, {}, {}, signal))[0];
      const during = (
        await runner.run(
          `select ${context}, root.id as root_id, exported.id as export_id
           from cell.data root cross join cell.main.data exported`,
          {'cell.data': [{id: 1}], 'cell.main.data': [{id: 9}]},
          {},
          signal
        )
      )[0];
      expect(during).toMatchObject({
        database_name: before?.database_name,
        schema_name: before?.schema_name,
        root_id: 1,
        export_id: 9
      });
      expect((await runner.run(`select ${context}`, {}, {}, signal))[0]).toEqual(before);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'retires a generation if restoring its collision search path fails',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run('select 0 as value', {}, {}, signal);
      const nativeQuery = vi.spyOn(AsyncDuckDBConnection.prototype, 'query');
      nativeQuery.mockRestore();
      const query = vi.spyOn(AsyncDuckDBConnection.prototype, 'query').mockImplementation(function (
        this: AsyncDuckDBConnection,
        source: string
      ) {
        if (source === "set search_path = ''") {
          return Promise.reject(new Error('The search path could not be restored.'));
        }
        return nativeQuery.call(this, source);
      });
      try {
        const outcomes = await Promise.allSettled([
          runner.run(
            'select root.id from cell.data root cross join cell.main.data exported',
            {'cell.data': [{id: 1}], 'cell.main.data': [{id: 2}]},
            {},
            signal
          ),
          runner.run('select 3 as value', {}, {}, signal)
        ]);
        expect(outcomes.map(outcome => outcome.status)).toEqual(['rejected', 'rejected']);
        const failed = outcomes[0];
        if (failed?.status !== 'rejected') {
          throw new Error('The failed search-path restoration unexpectedly succeeded.');
        }
        expect(String(failed.reason)).toContain('Restoring the SQL search path failed');
        expect(String(failed.reason)).toContain('could not be restored');
      } finally {
        query.mockRestore();
      }
      expect((await runner.run('select 4 as value', {}, {}, signal))[0]).toEqual({value: 4});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'preserves timestamp instants and their schema through subsequent SQL',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const rows = await runner.run(
        `select
          timestamp_s '2024-01-01 00:00:00' as seconds,
          timestamp_ms '2024-01-01 00:00:00.123' as millis,
          timestamp_ns '2024-01-01 00:00:00.123000000' as nanos,
          cast(null as timestamp_ns) as blank`,
        {},
        {},
        signal
      );
      expect(rows[0]).toEqual({
        seconds: new Date('2024-01-01T00:00:00.000Z'),
        millis: new Date('2024-01-01T00:00:00.123Z'),
        nanos: new Date('2024-01-01T00:00:00.123Z'),
        blank: null
      });
      expect(readTableColumns(rows)).toEqual([
        {name: 'seconds', type: 'datetime', hasBlank: false},
        {name: 'millis', type: 'datetime', hasBlank: false},
        {name: 'nanos', type: 'datetime', hasBlank: false},
        {name: 'blank', type: 'datetime', hasBlank: true}
      ]);
      expect(
        (
          await runner.run(
            `select typeof(seconds) as seconds_kind, typeof(millis) as millis_kind,
              typeof(nanos) as nanos_kind, typeof(blank) as blank_kind,
              millis + interval 1 day as tomorrow from cell.dates`,
            {'cell.dates': rows},
            {},
            signal
          )
        )[0]
      ).toEqual({
        seconds_kind: 'TIMESTAMP',
        millis_kind: 'TIMESTAMP',
        nanos_kind: 'TIMESTAMP',
        blank_kind: 'TIMESTAMP',
        tomorrow: new Date('2024-01-02T00:00:00.123Z')
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'retires queued queries without running them or disturbing the surviving query',
    async () => {
      const runner = start();
      const retired = new AbortController();
      const running = runner.run('select 1 as value', {}, {}, new AbortController().signal);
      const dropped = runner.run('select * from missing_table', {}, {}, retired.signal);
      retired.abort(new Error('The SQL cell was dropped.'));
      const rejected = expect(dropped).rejects.toThrow('was dropped');
      const survivor = runner.run('select 3 as value', {}, {}, new AbortController().signal);
      await rejected;
      expect((await running)[0]).toEqual({value: 1});
      expect((await survivor)[0]).toEqual({value: 3});
    },
    SQL_TIMEOUT_MS
  );

  test('disposing during an engine download settles pending work without waiting for the download', async () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
    const runner = start();
    const pending = runner.run('select 1', {}, {}, new AbortController().signal);
    await Promise.resolve();
    runner.dispose();
    await expect(pending).rejects.toThrow('was disposed');
    await expect(runner.run('select 2', {}, {}, new AbortController().signal)).rejects.toThrow(
      'was disposed'
    );
  });

  test(
    'fails already-queued work with its crashed generation and restarts only for a later invocation',
    async () => {
      const NativeWorker = Worker;
      const count = {started: 0};
      const url = URL.createObjectURL(
        new Blob(["throw new Error('SQL worker load failed');"], {type: 'text/javascript'})
      );
      vi.stubGlobal(
        'Worker',
        class extends NativeWorker {
          constructor(script: string | URL, options?: WorkerOptions) {
            count.started += 1;
            super(count.started === 1 ? url : script, options);
          }
        }
      );
      try {
        const runner = start();
        const signal = new AbortController().signal;
        const outcomes = await Promise.allSettled([
          runner.run('select 1 as value', {}, {}, signal),
          runner.run('select 2 as value', {}, {}, signal),
          runner.run('select 3 as value', {}, {}, signal)
        ]);
        expect(outcomes.map(outcome => outcome.status)).toEqual(['rejected', 'rejected', 'rejected']);
        for (const outcome of outcomes) {
          if (outcome.status === 'rejected') {
            expect(String(outcome.reason)).toContain('SQL stopped unexpectedly');
          }
        }
        expect(count.started).toBe(1);
        expect((await runner.run('select 4 as value', {}, {}, signal))[0]).toEqual({value: 4});
        expect(count.started).toBe(2);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    SQL_TIMEOUT_MS
  );

  test(
    'does not execute a query retired after DESCRIBE and leaves its sequence untouched',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run('select 1 as value; create sequence retirement_probe', {}, {}, signal);
      const retired = new AbortController();
      // A restored spy keeps its native delegate separate from the cancellation spy.
      const send = vi.spyOn(AsyncDuckDBConnection.prototype, 'send');
      send.mockRestore();
      const boundary = vi.spyOn(AsyncDuckDBConnection.prototype, 'send').mockImplementation(async function (
        this: AsyncDuckDBConnection,
        source: string
      ) {
        const result = await send.call(this, source);
        if (source === 'describe __typerion_result') {
          retired.abort(new Error('The SQL cell was retired after its columns arrived.'));
        }
        return result;
      });
      try {
        await expect(
          runner.run("select nextval('retirement_probe') as value", {}, {}, retired.signal)
        ).rejects.toThrow('retired after its columns arrived');
      } finally {
        boundary.mockRestore();
      }
      expect((await runner.run("select nextval('retirement_probe') as value", {}, {}, signal))[0]).toEqual({
        value: 1
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'preserves a query error, reports every failed cleanup, and retires an aborted transaction',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const outcomes = await Promise.allSettled([
        runner.run(
          "select $cell.controls.keep as value; begin; select cast('bad' as integer)",
          {},
          {'cell.controls.keep': 1},
          signal
        ),
        runner.run('select 2 as value', {}, {}, signal)
      ]);
      expect(outcomes.map(outcome => outcome.status)).toEqual(['rejected', 'rejected']);
      const first = outcomes[0];
      if (first?.status !== 'rejected') {
        throw new Error('The failing transaction unexpectedly finished.');
      }
      const message = String(first.reason);
      expect(message).toContain("Could not convert string 'bad'");
      expect(message).toContain('Dropping the SQL result failed');
      expect(message).toContain('Resetting SQL parameter cell.controls.keep failed');
      expect(message).toContain('Detaching SQL input tables failed');
      expect(
        (await runner.run("select getvariable('cell.controls.keep') is null as cleared", {}, {}, signal))[0]
      ).toEqual({cleared: true});
    },
    SQL_TIMEOUT_MS
  );

  test(
    'preserves Unicode, quoted semicolons, comments and macro statements in their original order',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const first = await runner.run(
        "select 'l''é;🙂' as label; -- ignored ;\ncreate macro probe_text() as $$a;b$$; /* ignored ; */ create macro probe_rows() as table (select probe_text() as text union all select 'é;🙂' as text); select probe_text(); -- trailing ;",
        {},
        {},
        signal
      );
      expect(first[0]).toEqual({label: "l'é;🙂"});
      expect([...(await runner.run('select * from probe_rows()', {}, {}, signal))]).toEqual([
        {text: 'a;b'},
        {text: 'é;🙂'}
      ]);
      await expect(
        runner.run('select 1 as value; create sequence parse_guard; select from', {}, {}, signal)
      ).rejects.toThrow('syntax error');
      await runner.run('select 1 as value; create sequence parse_guard', {}, {}, signal);
      expect((await runner.run("select nextval('parse_guard') as value", {}, {}, signal))[0]).toEqual({
        value: 1
      });
    },
    SQL_TIMEOUT_MS
  );

  test(
    'retiring a long appended setup statement lets already-queued SQL finish in the same engine',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await runner.run('select 0 as value', {}, {}, signal);
      const retired = new AbortController();
      const query = vi.spyOn(AsyncDuckDBConnection.prototype, 'query');
      query.mockRestore();
      const send = vi.spyOn(AsyncDuckDBConnection.prototype, 'send');
      send.mockRestore();
      const timers: ReturnType<typeof setTimeout>[] = [];
      const retireSource = (source: string): void => {
        if (source.includes('range(1000000000000)') && !source.startsWith('select json_serialize_sql(')) {
          timers.push(setTimeout(() => retired.abort(new Error('Retired during authored setup.')), 0));
        }
      };
      vi.spyOn(AsyncDuckDBConnection.prototype, 'query').mockImplementation(function (
        this: AsyncDuckDBConnection,
        source: string
      ) {
        const result = query.call(this, source);
        retireSource(source);
        return result;
      });
      vi.spyOn(AsyncDuckDBConnection.prototype, 'send').mockImplementation(function (
        this: AsyncDuckDBConnection,
        source: string
      ) {
        const result = send.call(this, source);
        retireSource(source);
        return result;
      });
      try {
        const outcomes = await Promise.allSettled([
          runner.run(
            'select 1 as value; select sum(i) as ignored from range(1000000000000) t(i)',
            {},
            {},
            retired.signal
          ),
          runner.run('select 9 as value', {}, {}, signal)
        ]);
        expect(outcomes.map(outcome => outcome.status)).toEqual(['rejected', 'fulfilled']);
        const stopped = outcomes[0];
        const survived = outcomes[1];
        if (stopped?.status !== 'rejected' || survived?.status !== 'fulfilled') {
          throw new Error('Retiring the setup statement failed to release the queued query.');
        }
        expect(String(stopped.reason)).toContain('Retired during authored setup.');
        expect(survived.value[0]).toEqual({value: 9});
      } finally {
        for (const timer of timers) {
          clearTimeout(timer);
        }
      }
    },
    SQL_TIMEOUT_MS
  );

  test(
    'blocks author-selected network files and extensions without preventing bound table reads',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      await expect(
        runner.run("select * from read_text('https://example.com/private.csv')", {}, {}, signal)
      ).rejects.toThrow();
      await expect(
        runner.run("select 1 as value; load 'https://example.com/untrusted.duckdb_extension'", {}, {}, signal)
      ).rejects.toThrow();
      expect(
        (await runner.run('select value from cell.input', {'cell.input': [{value: 7}]}, {}, signal))[0]
      ).toEqual({value: 7});
    },
    SQL_TIMEOUT_MS
  );

  test('never starts a Worker or fetches engine files until a query runs', () => {
    const fetcher = vi.fn(() => {
      throw new Error('unexpected download');
    });
    const worker = vi.fn(() => {
      throw new Error('unexpected Worker');
    });
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('Worker', worker);
    start().dispose();
    expect(fetcher).not.toHaveBeenCalled();
    expect(worker).not.toHaveBeenCalled();
  });
});

describe("SQL reading the notebook's files", () => {
  test(
    'reads JSON from a registered notebook file, without treating it as a URL',
    async () => {
      const rows = await start().run(
        "select name from read_json('data/stars.json')",
        {},
        {},
        new AbortController().signal,
        createListedFiles()
      );
      expect([...rows]).toEqual([{name: 'Vega'}]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'reads a listed file by either spelling, in place of a table or through read_csv',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const files = createListedFiles();

      const rows = await Promise.all(
        [
          "select * from 'data/stars.csv'",
          "select * from './data/stars.csv'",
          // DuckDB 1.32.0 names the path read_csv found no file at only in its IO error's words.
          "select * from read_csv('data/stars.csv')"
        ].map(async query => [...(await runner.run(query, {}, {}, signal, files))])
      );

      expect(rows).toEqual([[{name: 'Vega'}], [{name: 'Vega'}], [{name: 'Vega'}]]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    "reads /data/ as the notebook's own data/, as Python, R and TypeScript do, and refuses an unlisted one alike",
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const files = createListedFiles();

      const rows = await Promise.all(
        ["select * from '/data/stars.csv'", "select * from read_csv('/data/stars.csv')"].map(async query => [
          ...(await runner.run(query, {}, {}, signal, files))
        ])
      );

      expect(rows).toEqual([[{name: 'Vega'}], [{name: 'Vega'}]]);
      await expect(runner.run("select * from '/data/moons.csv'", {}, {}, signal, files)).rejects.toThrow(
        'This notebook has no file `data/moons.csv`.'
      );
      await expect(runner.run("select * from 'data/moons.csv'", {}, {}, signal, files)).rejects.toThrow(
        'This notebook has no file `data/moons.csv`.'
      );
    },
    SQL_TIMEOUT_MS
  );

  test(
    'a pattern reads every listed file it matches',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const files = createListedFiles();

      const scanned = await runner.run("select * from 'data/*.csv' order by name", {}, {}, signal, files);
      const read = await runner.run(
        "select * from read_csv('./data/*.csv') order by name",
        {},
        {},
        signal,
        files
      );

      expect([[...scanned], [...read]]).toEqual([
        [{name: 'Mars'}, {name: 'Vega'}],
        [{name: 'Mars'}, {name: 'Vega'}]
      ]);
    },
    SQL_TIMEOUT_MS
  );

  test(
    'names a file the lock does not list, or spells in another case',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const files = createListedFiles();

      await expect(
        runner.run("select * from read_csv('data/moons.csv')", {}, {}, signal, files)
      ).rejects.toThrow(new Error('This notebook has no file `data/moons.csv`.'));
      await expect(runner.run("select * from 'data/Stars.csv'", {}, {}, signal, files)).rejects.toThrow(
        new Error(
          "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`."
        )
      );
    },
    SQL_TIMEOUT_MS
  );
});

describe('SQL in a notebook with no files', () => {
  test(
    'a data path fails as a file the notebook lacks, and an ordinary query runs as before',
    async () => {
      const runner = start();
      const signal = new AbortController().signal;
      const files = createDataFiles(() => undefined, fetch).setRun(0, {});
      const sentence = new Error('This notebook has no file `data/moons.csv`.');

      await expect(runner.run("select * from 'data/moons.csv'", {}, {}, signal, files)).rejects.toThrow(
        sentence
      );
      await expect(
        runner.run("select * from read_csv('./data/moons.csv')", {}, {}, signal, files)
      ).rejects.toThrow(sentence);
      const rows = await runner.run('select 1 as one', {}, {}, signal, files);

      expect([...rows]).toEqual([{one: 1}]);
    },
    SQL_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** The notebook's files as a run lists them, each answered at once with its text. */
function createListedFiles(): DataFileReader {
  const texts: Readonly<Record<string, string>> = {
    'data/stars.csv': 'name\nVega\n',
    'data/stars.json': '[{"name":"Vega"}]',
    'data/planets.csv': 'name\nMars\n',
    'data/notes.txt': 'not a table'
  };
  const sha256 = 'a'.repeat(64);
  const files: DataFiles = createDataFiles(request => {
    queueMicrotask(() =>
      files.answer({
        channel: RUNTIME_CHANNEL,
        type: 'data-file',
        requestId: request.requestId,
        path: request.path,
        answer: {outcome: 'file', sha256, bytes: new TextEncoder().encode(texts[request.path]).buffer}
      })
    );
  }, fetch);
  return files.setRun(0, Object.fromEntries(Object.keys(texts).map(path => [path, sha256])));
}

/** @sideEffect Tracks the runner so each real-engine case releases it during teardown. */
function start(): SqlRunner {
  const runner = createSqlRunner();
  runners.push(runner);
  return runner;
}
