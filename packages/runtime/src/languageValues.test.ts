import {CELL_LANGUAGES} from '@typerionlabs/format/languages';
import type {CellLanguage} from '@typerionlabs/format/languages';
import {afterEach, expect, test} from 'vite-plus/test';

import {
  disposers,
  readExport,
  readFixture,
  runAndWait,
  runFixture,
  startRuntime
} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const VALUE_LANGUAGES = {
  ts: 'exchange',
  py: 'exchange',
  r: 'exchange',
  sql: 'exchange',
  lua: 'exchange',
  md: undefined,
  data: undefined
} as const satisfies Readonly<Record<CellLanguage, 'exchange' | undefined>>;

const EXCHANGING_LANGUAGES = CELL_LANGUAGES.filter(language => VALUE_LANGUAGES[language] !== undefined);
const LANGUAGE_PAIRS = EXCHANGING_LANGUAGES.flatMap(from =>
  EXCHANGING_LANGUAGES.filter(to => to !== from).map(to => ({from, to}))
);
const EXPECTED_VALUES = JSON.stringify(
  JSON.stringify([
    ['Vega', 34, false, true, [1, 3]],
    ['π', 8, true, false, [2, 4]]
  ])
);
const NATIVE_TIMEOUT_MS = 180_000;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

test(
  'retains and computes with values across every directed language pair',
  async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'language-values');
    const failures = runtime.messages.filter(
      message => message.type === 'cell-failed' || message.type === 'cell-skipped'
    );
    for (const {from, to} of LANGUAGE_PAIRS) {
      const verifier = 'verify-' + from + '-' + to;
      const values = runtime.messages.flatMap(message => readExport(message, verifier, 'values') ?? []);
      expect(values, from + ' → ' + to + ': ' + JSON.stringify(failures)).toEqual([EXPECTED_VALUES]);
    }
  },
  NATIVE_TIMEOUT_MS
);

test(
  'keeps calendar dates separate from midnight timestamps and clocks across native languages',
  async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'sql-origin',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql';
export const rows = await query("select date '2026-11-03' as day, timestamp '2026-11-03 00:00:00' as moment, time '00:15:12.123456' as clock");`
      },
      {
        name: 'python-reader',
        language: 'python',
        source: `from cell.sql_origin import rows
import datetime
row = rows[0]
assert type(row['day']) is datetime.date, repr(row['day'])
assert type(row['moment']) is datetime.datetime
assert row['moment'].tzinfo is datetime.timezone.utc
assert type(row['clock']) is datetime.time
day, moment, clock = row['day'], row['moment'], row['clock']
__all__ = ['day', 'moment', 'clock']`
      },
      {
        name: 'lua-relay',
        language: 'lua',
        source: `local input = require("cell.python-reader")
return {day=input.day, moment=input.moment, clock=input.clock}`
      },
      {
        name: 'python-after-lua',
        language: 'python',
        source: `from cell.lua_relay import day, moment, clock
import datetime
assert type(day) is datetime.date
assert type(moment) is datetime.datetime
assert type(clock) is datetime.time
assert clock.isoformat() == '00:15:12.123456'
passed = True
__all__ = ['passed']`
      },
      {
        name: 'r-reader',
        language: 'r',
        source: `stopifnot(identical(class(cell.lua_relay::day), "Date"))
stopifnot(inherits(cell.lua_relay::moment, "POSIXct"))
#' @export
day <- cell.lua_relay::day
#' @export
passed <- TRUE`
      },
      {
        name: 'back-in-python',
        language: 'python',
        source: `from cell.r_reader import day
import datetime
assert type(day) is datetime.date, repr(day)
assert day.isoformat() == '2026-11-03'
passed = True
__all__ = ['passed']`
      }
    ]);
    const failures = runtime.messages.filter(
      message => message.type === 'cell-failed' || message.type === 'cell-skipped'
    );
    expect(failures).toEqual([]);
    expect(
      runtime.messages.flatMap(message => readExport(message, 'back-in-python', 'passed') ?? [])
    ).toEqual(['true']);
    expect(
      runtime.messages.flatMap(message => readExport(message, 'python-after-lua', 'passed') ?? [])
    ).toEqual(['true']);
  },
  NATIVE_TIMEOUT_MS
);

test(
  'exports declared missing columns and helper-free Lua rows to each other language',
  async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'lua-origin',
        language: 'lua',
        source: `local value = require("typerion.value")
return {
  rows=value.rows({{x=1}, {x=2}}, {
    {name="x", type="number", hasBlank=false},
    {name="y", type="text", hasBlank=true}
  }),
  plain={{x=1, ok=true}, {ok=false, x=2}},
  text="π",
  binary=string.char(0, 255, 128)
}`
      },
      {
        name: 'ts-reader',
        javascript: `import {rows, plain, text, binary} from 'cell:lua-origin';
export const passed = rows.every(row => Object.hasOwn(row, 'y') && row.y === null)
  && plain[0].ok === true && plain[1].ok === false && text === 'π'
  && binary instanceof Uint8Array && binary[1] === 255;`
      },
      {
        name: 'py-reader',
        language: 'python',
        source: `from cell.lua_origin import rows, plain, text, binary
assert all('y' in row and row['y'] is None for row in rows)
assert plain[0]['ok'] is True and plain[1]['ok'] is False
assert text == 'π' and bytes(binary) == bytes([0, 255, 128])
passed = True
__all__ = ['passed']`
      },
      {
        name: 'r-reader',
        language: 'r',
        source: `stopifnot(is.data.frame(cell.lua_origin::rows))
stopifnot(all(is.na(cell.lua_origin::rows$y)))
stopifnot(is.data.frame(cell.lua_origin::plain))
stopifnot(identical(cell.lua_origin::plain$ok, c(TRUE, FALSE)))
#' @export
passed <- TRUE`
      },
      {
        name: 'sql-reader',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql';
import {rows as input} from 'cell:lua-origin';
export const rows = await query("select x, y is null as missing from cell.lua_origin.rows order by x", {'cell.lua_origin.rows': input});`
      },
      {
        name: 'sql-verifier',
        javascript: `import {rows} from 'cell:sql-reader';
export const passed = rows.length === 2 && rows.every(row => row.missing === true);`
      }
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    for (const cell of ['ts-reader', 'py-reader', 'r-reader', 'sql-verifier']) {
      expect(
        runtime.messages.flatMap(message => readExport(message, cell, 'passed') ?? []),
        cell
      ).toEqual(['true']);
    }
  },
  NATIVE_TIMEOUT_MS
);

test(
  'matches Python scalar delivery for Lua numbers, text and explicit or invalid-UTF-8 bytes',
  async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'python-origin',
        language: 'python',
        source: `count: int = 3
wide: int = 9007199254740993
text: str = 'π\\0🌙'
binary: bytes = b'ready'
__all__ = ['count', 'wide', 'text', 'binary']`
      },
      {
        name: 'lua-origin',
        language: 'lua',
        source: `local value = require("typerion.value")
return {count=3, wide=9007199254740993, text="π\\0🌙",
  binary=value.bytes("ready"), invalid=string.char(255)}`
      },
      {
        name: 'ts-reader',
        javascript: `import * as py from 'cell:python-origin';
import * as lua from 'cell:lua-origin';
export const passed = py.count + 1 === 4 && lua.count + 1 === 4
  && py.wide === 9007199254740993n && lua.wide === py.wide
  && py.text === 'π\\0🌙' && lua.text === py.text
  && py.binary instanceof Uint8Array && lua.binary instanceof Uint8Array
  && new TextDecoder().decode(py.binary) === 'ready'
  && new TextDecoder().decode(lua.binary) === 'ready'
  && lua.invalid instanceof Uint8Array && lua.invalid[0] === 255;`
      },
      {
        name: 'python-reader',
        language: 'python',
        source: `from cell.lua_origin import count, wide, text, binary, invalid
assert type(count) is int and count + 1 == 4
assert type(wide) is int and wide == 9007199254740993
assert type(text) is str and text == 'π\\0🌙'
assert type(binary) is bytes and binary == b'ready'
assert type(invalid) is bytes and invalid == bytes([255])
passed = True
__all__ = ['passed']`
      },
      {
        name: 'lua-reader',
        language: 'lua',
        source: `local py = require("cell.python-origin")
assert(py.count + 1 == 4 and py.wide == 9007199254740993)
assert(py.text == "π\\0🌙" and py.binary.value == "ready")
return {wide=py.wide, text=py.text, binary=py.binary}`
      },
      {
        name: 'relay-verifier',
        javascript: `import {wide, text, binary} from 'cell:lua-reader';
export const passed = wide === 9007199254740993n && text === 'π\\0🌙'
  && binary instanceof Uint8Array && new TextDecoder().decode(binary) === 'ready';`
      }
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    for (const cell of ['ts-reader', 'python-reader', 'relay-verifier']) {
      expect(
        runtime.messages.flatMap(message => readExport(message, cell, 'passed') ?? []),
        cell
      ).toEqual(['true']);
    }
  },
  NATIVE_TIMEOUT_MS
);

test.each(['typescript', 'python', 'sql', 'lua'] as const)(
  'R NaN stays numeric and NA stays missing in %s scalars, vectors and columns',
  async receiver => {
    const runtime = startRuntime();
    const source = {
      name: 'origin',
      language: 'r' as const,
      source: `#' @export
nan <- NaN
#' @export
missing <- NA_real_
#' @export
values <- c(NaN, 1)
#' @export
frame <- data.frame(value = c(NaN, NA_real_, 1))`
    };
    const readers = {
      lua: {
        name: 'reader',
        language: 'lua' as const,
        source: `local origin = require("cell.origin")
assert(origin.nan ~= origin.nan and origin.missing == nil)
assert(origin.values[1] ~= origin.values[1] and origin.values[2] == 1)
assert(origin.frame[1].value ~= origin.frame[1].value)
assert(origin.frame[2].value == nil and origin.frame[3].value == 1)
return {passed=true}`
      },
      typescript: {
        name: 'reader',
        javascript: `import {nan, missing, values, frame} from 'cell:origin';
export const passed = Number.isNaN(nan) && missing === null &&
  Number.isNaN(values[0]) && values[1] === 1 &&
  Number.isNaN(frame[0].value) && frame[1].value === null && frame[2].value === 1;`
      },
      python: {
        name: 'reader',
        language: 'python' as const,
        source: `from cell.origin import nan, missing, values, frame
import math
assert math.isnan(nan) and missing is None
assert math.isnan(values[0]) and values[1] == 1
assert math.isnan(frame[0]['value']) and frame[1]['value'] is None and frame[2]['value'] == 1
passed = True
__all__ = ['passed']`
      },
      sql: {
        name: 'reader',
        language: 'sql' as const,
        javascript: `import {nan, missing, values, frame} from 'cell:origin';
import {query} from 'typerion:sql';
const scalar = await query('select isnan($cell.origin.nan) and $cell.origin.missing is null and isnan($cell.origin.values[1]) and $cell.origin.values[2] = 1 as passed', {}, {'cell.origin.nan': nan, 'cell.origin.missing': missing, 'cell.origin.values': values});
const column = await query('select count(*) filter (where isnan(value)) = 1 and count(*) filter (where value is null) = 1 and count(*) filter (where value = 1) = 1 as passed from cell.origin.frame', {'cell.origin.frame': frame});
export const passed = scalar[0].passed && column[0].passed;`
      }
    };
    await runAndWait(runtime, [source, readers[receiver]]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  },
  NATIVE_TIMEOUT_MS
);

test.each(['typescript', 'python', 'r', 'lua'] as const)(
  'SQL BLOB reaches %s as exact bytes, including empty and missing values',
  async receiver => {
    const runtime = startRuntime();
    const readers = {
      lua: {
        name: 'reader',
        language: 'lua' as const,
        source: `local origin = require("cell.origin")
local expected = string.char(0, 128, 255, 92, 65)
assert(origin.value.value == expected)
assert(origin.rows[1].empty.value == "" and origin.rows[1].missing == nil)
assert(origin.rows[1].nested[1].value.value == expected)
return {passed=true}`
      },
      typescript: {
        name: 'reader',
        javascript: `import {value, rows} from 'cell:origin';
export const passed = value instanceof Uint8Array && [...value].join(',') === '0,128,255,92,65' &&
  rows[0].empty instanceof Uint8Array && rows[0].empty.length === 0 && rows[0].missing === null &&
  rows[0].nested[0].value instanceof Uint8Array && [...rows[0].nested[0].value].join(',') === '0,128,255,92,65';`
      },
      python: {
        name: 'reader',
        language: 'python' as const,
        source: `from cell.origin import value, rows
assert type(value) is bytes and value == bytes([0, 128, 255, 92, 65])
assert rows[0]['empty'] == b'' and type(rows[0]['empty']) is bytes
assert rows[0]['missing'] is None
assert rows[0]['nested'][0]['value'] == value and type(rows[0]['nested'][0]['value']) is bytes
passed = True
__all__ = ['passed']`
      },
      r: {
        name: 'reader',
        language: 'r' as const,
        source: `value <- cell.origin::value
rows <- cell.origin::rows
stopifnot(is.raw(value), identical(as.integer(value), c(0L, 128L, 255L, 92L, 65L)))
stopifnot(is.raw(rows$empty[[1]]), length(rows$empty[[1]]) == 0, is.null(rows$missing[[1]]))
stopifnot(identical(rows$nested[[1]][[1]]$value, value))
#' @export
passed <- TRUE`
      }
    };
    await runAndWait(runtime, [
      {
        name: 'origin',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql';
export const rows = await query("select from_hex('0080FF5C41') as value, ''::blob as empty, null::blob as missing, [{'value': from_hex('0080FF5C41')}] as nested");
export const value = rows[0].value;`
      },
      readers[receiver]
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  },
  NATIVE_TIMEOUT_MS
);

test.each([
  {
    kind: 'calendar days',
    sqlType: 'date',
    start: '2026-11-03',
    end: '2026-11-04',
    expected: ['date', '2026-11-03', 'None']
  },
  {
    kind: 'midnight timestamps',
    sqlType: 'timestamp',
    start: '2026-11-03 00:00:00',
    end: '2026-11-04 00:00:00',
    expected: ['datetime', '2026-11-03T00:00:00+00:00', 'UTC']
  }
])(
  'a chart of $kind keeps its temporal kind in a Python pick',
  async ({sqlType, start, end, expected}) => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'source',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql';
export const rows = await query("select ${sqlType} '${start}' as at, 1 as amount union all select ${sqlType} '${end}', 2");`
      },
      {
        name: 'chart',
        javascript: `import {chart} from 'typerion:view';
import {rows} from 'cell:source';
export const span = chart({
  data: {values: rows}, mark: 'line',
  encoding: {
    x: {field: 'at', type: 'temporal', scale: {type: 'utc', nice: false}},
    y: {field: 'amount', type: 'quantitative'}
  }
}, {pick: 'x'});`
      },
      {
        name: 'reader',
        language: 'python',
        source: `from cell.chart import span
import json
end = span.range[0]
summary = json.dumps([type(end).__name__, end.isoformat(), str(getattr(end, 'tzinfo', None))], separators=(',', ':'))
__all__ = ['summary']`
      }
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'summary') ?? [])).toEqual([
      JSON.stringify(JSON.stringify(expected))
    ]);
  },
  NATIVE_TIMEOUT_MS
);

test.each(['python', 'r'] as const)(
  'nested SQL DATE remains a calendar day when read by %s',
  async receiver => {
    const runtime = startRuntime();
    const readers = {
      python: {
        name: 'reader',
        language: 'python' as const,
        source: `from cell.origin import rows
import datetime
entry = rows[0]['entry']
assert type(entry['day']) is datetime.date
assert type(entry['days'][0]) is datetime.date
assert entry['days'][0].isoformat() == '2026-11-03'
assert entry['days'][1] is None
passed = True
__all__ = ['passed']`
      },
      r: {
        name: 'reader',
        language: 'r' as const,
        source: `entry <- cell.origin::rows$entry[[1]]
stopifnot(inherits(entry$day, "Date"), inherits(entry$days[[1]], "Date"))
stopifnot(identical(as.character(entry$days[[1]]), "2026-11-03"), is.null(entry$days[[2]]))
#' @export
passed <- TRUE`
      }
    };
    await runAndWait(runtime, [
      {
        name: 'origin',
        language: 'sql',
        javascript: `import {query} from 'typerion:sql';
export const rows = await query("select {'day': date '2026-11-03', 'days': [date '2026-11-03', null]} as entry");`
      },
      readers[receiver]
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  },
  NATIVE_TIMEOUT_MS
);

test.each(['python', 'r', 'sql', 'lua'] as const)(
  'refuses repeated column names before a %s table loses data',
  async producer => {
    const runtime = startRuntime();
    const frameCell = readFixture('sql-schema-roundtrip').find(cell => cell.name === 'native-frames');
    if (frameCell === undefined || !('language' in frameCell) || frameCell.language !== 'python') {
      throw new Error('The frame fixture needs its Python package manifest.');
    }
    const origins = {
      python: {
        name: 'origin',
        language: 'python' as const,
        packages: frameCell.packages,
        source:
          "import pandas as pd\nvalue = pd.DataFrame([[1, 2, 3, 4, 5]], columns=['x', 'y', 'y', 'x', 'x'])\n__all__ = ['value']"
      },
      lua: {
        name: 'origin',
        language: 'lua' as const,
        source: `local value = require("typerion.value")
return {rows=value.rows({{x=1, y=2}}, {
  {name="x", type="number", hasBlank=false},
  {name="y", type="number", hasBlank=false},
  {name="y", type="number", hasBlank=false},
  {name="x", type="number", hasBlank=false}
})}`
      },
      r: {
        name: 'origin',
        language: 'r' as const,
        source: "#' @export\nvalue <- data.frame(x = 1, y = 2, y = 3, x = 4, x = 5, check.names = FALSE)"
      },
      sql: {
        name: 'origin',
        language: 'sql' as const,
        javascript:
          "import {query} from 'typerion:sql';\nexport const value = await query('select 1 as x, 2 as y, 3 as y, 4 as x, 5 as x');"
      }
    };
    await runAndWait(runtime, [origins[producer]]);
    const failure = runtime.messages.find(message => message.type === 'cell-failed');
    expect(failure).toMatchObject({type: 'cell-failed', name: 'origin'});
    if (failure?.type === 'cell-failed') {
      expect(failure.error).toContain(
        'This table has two columns named `y`. Give each column a different name before sharing it between languages.'
      );
    }
  },
  NATIVE_TIMEOUT_MS
);

test(
  'pandas indexes become leading columns without changing native frames or Series',
  async () => {
    const runtime = startRuntime();
    const frameCell = readFixture('sql-schema-roundtrip').find(cell => cell.name === 'native-frames');
    if (frameCell === undefined || !('language' in frameCell) || frameCell.language !== 'python') {
      throw new Error('The frame fixture needs its Python package manifest.');
    }
    await runAndWait(runtime, [
      {
        name: 'origin',
        language: 'python',
        packages: frameCell.packages,
        source: `import pandas as pd
default = pd.DataFrame({'x': [1, 2]})
named = default.rename_axis('key')
offset = pd.DataFrame({'x': [1, 2]}, index=pd.RangeIndex(5, 7))
labels = pd.DataFrame({'x': [1, 2]}, index=['a', 'b'])
multi = pd.DataFrame({'x': [1, 2]}, index=pd.MultiIndex.from_tuples([('a', 3), ('b', 4)], names=['group', None]))
fallback = pd.DataFrame({'index': [1, 2]}, index=['a', 'b'])
empty = pd.DataFrame({'x': pd.Series([], dtype='int64')}).rename_axis('key')
empty_offset = pd.DataFrame({'x': pd.Series([], dtype='int64')}, index=pd.RangeIndex(5, 5))
series = pd.Series([1, 2], index=['a', 'b'], name='x')
__all__ = ['default', 'named', 'offset', 'labels', 'multi', 'fallback', 'empty', 'empty_offset', 'series']`
      },
      {
        name: 'reader',
        javascript: `import {default as plain, named, offset, labels, multi, fallback, empty, empty_offset, series} from 'cell:origin';
const expected = [
  [{x: 1}, {x: 2}],
  [{key: 0, x: 1}, {key: 1, x: 2}],
  [{index: 5, x: 1}, {index: 6, x: 2}],
  [{index: 'a', x: 1}, {index: 'b', x: 2}],
  [{group: 'a', level_1: 3, x: 1}, {group: 'b', level_1: 4, x: 2}],
  [{level_0: 'a', index: 1}, {level_0: 'b', index: 2}],
  [], [1, 2]
];
export const passed = JSON.stringify([plain, named, offset, labels, multi, fallback, empty, series]) === JSON.stringify(expected) &&
  empty.columnTypes.map(column => column.name).join(',') === 'key,x' &&
  empty_offset.columnTypes.map(column => column.name).join(',') === 'index,x';`
      },
      {
        name: 'native',
        language: 'python',
        source: `from cell.origin import named, multi, series
assert named.index.name == 'key' and list(named.columns) == ['x']
assert multi.index.names == ['group', None] and list(multi.columns) == ['x']
assert list(series.index) == ['a', 'b'] and type(series).__name__ == 'Series'
passed = True
__all__ = ['passed']`
      }
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    for (const reader of ['reader', 'native']) {
      expect(runtime.messages.flatMap(message => readExport(message, reader, 'passed') ?? [])).toEqual([
        'true'
      ]);
    }
  },
  NATIVE_TIMEOUT_MS
);

test.each(['sql', 'r', 'lua'] as const)(
  'pandas row labels and MultiIndex column names reach %s as leading columns',
  async receiver => {
    const runtime = startRuntime();
    const frameCell = readFixture('sql-schema-roundtrip').find(cell => cell.name === 'native-frames');
    if (frameCell === undefined || !('language' in frameCell) || frameCell.language !== 'python') {
      throw new Error('The frame fixture needs its Python package manifest.');
    }
    const readers = {
      sql: {
        name: 'reader',
        language: 'sql' as const,
        javascript: `import {summary, spread} from 'cell:origin';
import {query} from 'typerion:sql';
const rows = await query("select (select string_agg(index || ':' || mean, ',' order by index) from cell.origin.summary) || '|' || (select string_agg(g || ':' || v_max::integer, ',' order by g) from cell.origin.spread) as passed", {'cell.origin.summary': summary, 'cell.origin.spread': spread});
export const passed = rows[0].passed === 'h:1.5,v:1.5|x:2,y:4';`
      },
      r: {
        name: 'reader',
        language: 'r' as const,
        source: `summary <- cell.origin::summary
spread <- cell.origin::spread
stopifnot(identical(names(summary)[1:2], c("index", "count")), identical(summary$index, c("h", "v")))
stopifnot(identical(names(spread), c("g", "v_mean", "v_max")), identical(spread$v_max, c(2, 4)))
#' @export
passed <- TRUE`
      },
      lua: {
        name: 'reader',
        language: 'lua' as const,
        source: `local origin = require("cell.origin")
assert(origin.summary[1].index == "h" and origin.summary[2].index == "v")
assert(origin.spread[1].g == "x" and origin.spread[2].v_max == 4)
return {passed=true}`
      }
    };
    await runAndWait(runtime, [
      {
        name: 'origin',
        language: 'python',
        packages: frameCell.packages,
        source: `import pandas as pd
df = pd.DataFrame({'g': ['x', 'x', 'y'], 'h': [1, 2, 1], 'v': [1.0, 2.0, 4.0]})
summary = df[['h', 'v']].iloc[:2].describe().T
spread = df.groupby('g')[['v']].agg(['mean', 'max'])
__all__ = ['summary', 'spread']`
      },
      readers[receiver]
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  },
  NATIVE_TIMEOUT_MS
);

test.each([
  {language: 'python', expression: "pd.DataFrame({'x': [1]}, index=pd.Index(['a'], name='x'))", name: 'x'},
  {
    language: 'python',
    expression: "pd.DataFrame({'index': [1], 'level_0': [2]}, index=['a'])",
    name: 'level_0'
  },
  {
    language: 'python',
    expression: "pd.DataFrame({'x': [1]}, index=pd.MultiIndex.from_tuples([('a', 2)], names=['key', 'key']))",
    name: 'key'
  },
  {language: 'r', expression: 'data.frame(rowname = 1, row.names = "a")', name: 'rowname'}
] as const)(
  'refuses the colliding $name label in $language',
  async ({language, expression, name}) => {
    const runtime = startRuntime();
    const frameCell = readFixture('sql-schema-roundtrip').find(cell => cell.name === 'native-frames');
    if (frameCell === undefined || !('language' in frameCell) || frameCell.language !== 'python') {
      throw new Error('The frame fixture needs its Python package manifest.');
    }
    const source =
      language === 'python'
        ? {
            name: 'origin',
            language,
            packages: frameCell.packages,
            source: `import pandas as pd\nvalue = ${expression}\n__all__ = ['value']`
          }
        : {name: 'origin', language, source: `#' @export\nvalue <- ${expression}`};
    await runAndWait(runtime, [source]);
    const failure = runtime.messages.find(message => message.type === 'cell-failed');
    expect(failure).toMatchObject({type: 'cell-failed', name: 'origin'});
    if (failure?.type === 'cell-failed') {
      expect(failure.error).toContain('`' + name + '`');
    }
  },
  NATIVE_TIMEOUT_MS
);

test.each(['typescript', 'python', 'sql', 'lua'] as const)(
  'R matrices retain nested rows and singleton dimensions at the %s boundary',
  async receiver => {
    const runtime = startRuntime();
    const readers = {
      lua: {
        name: 'reader',
        language: 'lua' as const,
        source: `local origin = require("cell.origin")
assert(#origin.matrix == 2 and #origin.matrix[1] == 3)
assert(origin.matrix[1][1] == 1 and origin.matrix[1][3] == 5 and origin.matrix[2][2] == 4)
assert(#origin.row == 1 and origin.row[1][3] == 3)
assert(#origin.column == 3 and #origin.column[1] == 1 and origin.column[3][1] == 3)
assert(origin.single[1][1] == 42 and origin.scalar == 42)
assert(#origin.empty == 2 and #origin.empty[1] == 0 and #origin.empty[2] == 0)
assert(origin.cube[1][1][2] == 5 and origin.cube[2][2][2] == 8)
assert(origin.frame[1].nested[2] == 3 and origin.frame[2].nested[2] == 4)
return {passed=true}`
      },
      typescript: {
        name: 'reader',
        javascript: `import {matrix, row, column, single, empty, cube, scalar, frame} from 'cell:origin';
export const passed = JSON.stringify([matrix, row, column, single, empty, cube, scalar, frame]) ===
  JSON.stringify([[[1, 3, 5], [2, 4, 6]], [[1, 2, 3]], [[1], [2], [3]], [[42]], [[], []],
    [[[1, 5], [3, 7]], [[2, 6], [4, 8]]], 42, [{id: 1, nested: [1, 3]}, {id: 2, nested: [2, 4]}]]);`
      },
      python: {
        name: 'reader',
        language: 'python' as const,
        source: `from cell.origin import matrix, row, column, single, empty, cube, scalar, frame
assert matrix == [[1, 3, 5], [2, 4, 6]]
assert row == [[1, 2, 3]] and column == [[1], [2], [3]] and single == [[42]]
assert empty == [[], []] and cube == [[[1, 5], [3, 7]], [[2, 6], [4, 8]]] and scalar == 42
assert frame == [{'id': 1, 'nested': [1, 3]}, {'id': 2, 'nested': [2, 4]}]
passed = True
__all__ = ['passed']`
      },
      sql: {
        name: 'reader',
        language: 'sql' as const,
        javascript: `import {matrix} from 'cell:origin';
import {query} from 'typerion:sql';
export const rows = await query('select $cell.origin.matrix', {}, {'cell.origin.matrix': matrix});`
      }
    };
    await runAndWait(runtime, [
      {
        name: 'origin',
        language: 'r',
        source: `#' @export
matrix <- matrix(1:6, nrow = 2, dimnames = list(c('a', 'b'), c('x', 'y', 'z')))
#' @export
row <- matrix(1:3, nrow = 1)
#' @export
column <- matrix(1:3, ncol = 1)
#' @export
single <- matrix(42, nrow = 1)
#' @export
empty <- matrix(numeric(0), nrow = 2, ncol = 0)
#' @export
cube <- array(1:8, dim = c(2, 2, 2))
#' @export
scalar <- c(42)
#' @export
frame <- data.frame(id = 1:2)
frame$nested <- I(matrix(1:4, nrow = 2))`
      },
      readers[receiver]
    ]);
    const failures = runtime.messages.filter(
      message => message.type === 'cell-failed' || message.type === 'cell-skipped'
    );
    if (receiver === 'sql') {
      expect(failures).toMatchObject([{type: 'cell-failed', name: 'reader'}]);
      expect(failures[0]).toHaveProperty('error', expect.stringContaining('`$cell.origin.matrix`'));
      return;
    }
    expect(failures).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'passed') ?? [])).toEqual([
      'true'
    ]);
  },
  NATIVE_TIMEOUT_MS
);
