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
  md: undefined,
  data: undefined
} as const satisfies Readonly<Record<CellLanguage, 'exchange' | undefined>>;

const EXCHANGING_LANGUAGES = CELL_LANGUAGES.filter(language => VALUE_LANGUAGES[language] !== undefined);
const LANGUAGE_PAIRS = EXCHANGING_LANGUAGES.flatMap(from =>
  EXCHANGING_LANGUAGES.filter(to => to !== from).map(to => ({from, to}))
);
const EXPECTED_VALUES = JSON.stringify(
  JSON.stringify([
    ['Vega', 34, false, true],
    ['π', 8, true, false]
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
        name: 'r-reader',
        language: 'r',
        source: `stopifnot(identical(class(cell.python_reader::day), "Date"))
stopifnot(inherits(cell.python_reader::moment, "POSIXct"))
#' @export
day <- cell.python_reader::day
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
  },
  NATIVE_TIMEOUT_MS
);

test.each(['typescript', 'python', 'sql'] as const)(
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

test.each(['typescript', 'python', 'r'] as const)(
  'SQL BLOB reaches %s as exact bytes, including empty and missing values',
  async receiver => {
    const runtime = startRuntime();
    const readers = {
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

test.each(['python', 'r', 'sql'] as const)(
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
        source: "import pandas as pd\nvalue = pd.DataFrame([[1, 2]], columns=['x', 'x'])\n__all__ = ['value']"
      },
      r: {
        name: 'origin',
        language: 'r' as const,
        source: "#' @export\nvalue <- data.frame(x = 1, x = 2, check.names = FALSE)"
      },
      sql: {
        name: 'origin',
        language: 'sql' as const,
        javascript:
          "import {query} from 'typerion:sql';\nexport const value = await query('select 1 as x, 2 as x');"
      }
    };
    await runAndWait(runtime, [origins[producer]]);
    const failure = runtime.messages.find(message => message.type === 'cell-failed');
    expect(failure).toMatchObject({type: 'cell-failed', name: 'origin'});
    if (failure?.type === 'cell-failed') {
      expect(failure.error).toContain('`x`');
    }
  },
  NATIVE_TIMEOUT_MS
);
