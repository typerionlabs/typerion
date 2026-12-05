import {CELL_LANGUAGES} from '@typerionlabs/format/languages';
import type {CellLanguage} from '@typerionlabs/format/languages';
import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, runFixture, startRuntime} from '#/runtimeHost.fixture.ts';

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
