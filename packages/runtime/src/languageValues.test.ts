import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, runFixture, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const EXCHANGING_LANGUAGES = ['ts', 'py', 'r', 'sql'] as const;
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

afterAll(() => {
  for (const dispose of disposers) {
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
