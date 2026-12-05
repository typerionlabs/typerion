import {isCalendarDate, markCalendarDate} from '@typerionlabs/format/temporal';
import {expect, test} from 'vite-plus/test';

import {
  attachTableColumns,
  describeTableColumns,
  prepareTableClone,
  readTableColumns,
  restoreTableColumns
} from '#/sandbox/tableColumns.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

test('preserves calendar identity through aliases, maps and sets without reclassifying midnight timestamps', () => {
  const day = markCalendarDate(new Date('2026-11-03'));
  const instant = new Date('2026-11-03');
  const graph = {
    day,
    instant,
    again: day,
    againInstant: instant,
    byDay: new Map([[day, instant]]),
    nested: new Map([['days', new Set([day])]])
  };
  const received = restoreTableColumns(structuredClone(prepareTableClone(graph))) as typeof graph;
  expect(isCalendarDate(received.day)).toBe(true);
  expect(isCalendarDate(received.instant)).toBe(false);
  expect(received.day).toBe(received.again);
  expect(received.nested.get('days')?.has(received.day)).toBe(true);
  expect(received.againInstant).toBe(received.instant);
  expect(received.byDay.get(received.day)).toBe(received.instant);
});

test('rejects invalid date occurrence metadata before restoring any table schema', () => {
  const day = markCalendarDate(new Date('2026-11-03'));
  const rows = attachTableColumns([{day}], [{name: 'day', type: 'date', hasBlank: false}]);
  const transport = structuredClone(prepareTableClone(rows));
  const date = [...transport.dates.keys()][0]!;
  const dates = new Map(transport.dates).set(date, {isDay: true, positions: new Set([99])});
  expect(() => restoreTableColumns({...transport, dates})).toThrow(
    'private metadata must name a date in its value'
  );
  expect(readTableColumns(transport.value as unknown[])).toBeUndefined();
  expect(isCalendarDate(date)).toBe(false);
});

test('retains empty table column types through cloning and rejects malformed or oversized metadata', () => {
  const rows = Object.assign([], {columnTypes: [{name: 'when', type: 'date', hasBlank: true}]});
  expect(readTableColumns(structuredClone(rows))).toEqual([{name: 'when', type: 'date', hasBlank: true}]);
  expect(readTableColumns([])).toBeUndefined();
  expect(() =>
    readTableColumns(Object.assign([], {columnTypes: [{name: 'x', type: 'invalid', hasBlank: false}]}))
  ).toThrow("isn't valid");
  expect(() =>
    readTableColumns(
      Object.assign([], {
        columnTypes: Array.from({length: MAX_TABLE_COLUMNS + 1}, (_, id) => ({
          name: String(id),
          type: 'text',
          hasBlank: false
        }))
      })
    )
  ).toThrow("isn't valid");
});

test('infers kinds and blanks without formatting objects or inheriting missing row properties', () => {
  const object = {
    toJSON: () => {
      throw new Error('Column inference must not format values.');
    }
  };
  expect(
    describeTableColumns([
      {n: 1, date: markCalendarDate(new Date(0)), ok: false, object},
      {n: null, date: undefined, ok: true, object}
    ])
  ).toEqual([
    {name: 'n', type: 'number', hasBlank: true},
    {name: 'date', type: 'date', hasBlank: true},
    {name: 'ok', type: 'boolean', hasBlank: false},
    {name: 'object', type: 'other', hasBlank: false}
  ]);
  expect(describeTableColumns([{constructor: 'own'}, {}])).toEqual([
    {name: 'constructor', type: 'text', hasBlank: true}
  ]);
});

test('carries private empty-pick metadata across structured cloning and caps columns before reading entries', () => {
  const columns = [{name: 'value', type: 'number', hasBlank: false}];
  const picked: unknown[] = [];
  Object.defineProperty(picked, 'columnTypes', {value: columns});
  const transported = restoreTableColumns(structuredClone(prepareTableClone(picked)));
  if (!Array.isArray(transported)) {
    throw new Error('A transported table must remain an array.');
  }
  expect(readTableColumns(transported)).toEqual(columns);
  expect(Object.keys(picked)).toEqual([]);
  const oversized = Array.from({length: MAX_TABLE_COLUMNS + 1}, () => undefined);
  Object.defineProperty(oversized, 0, {
    get: () => {
      throw new Error('Column entries must not be read.');
    }
  });
  expect(() => readTableColumns(Object.assign([], {columnTypes: oversized}))).toThrow("isn't valid");
});

test('uses one native clone to preserve schema and aliases through objects, Map, Set and cycles', () => {
  const columns = [{name: 'value', type: 'number', hasBlank: true}] as const;
  const rows = [{value: null}];
  expect(attachTableColumns(rows, columns)).toBe(rows);
  const nested = {rows, again: rows, mapped: new Map([[rows, rows]]), set: new Set<unknown>([rows])};
  nested.set.add(nested);
  const prepared = prepareTableClone(nested);
  expect(prepared.value).toBe(nested);
  expect((prepared.value as typeof nested).rows[0]).toBe(rows[0]);
  expect(prepared.columns.get(rows)).toEqual(columns);
  const cloned = structuredClone(prepared);
  const received = restoreTableColumns(cloned) as typeof nested;
  expect(received.rows).not.toBe(rows);
  expect(received.rows[0]).not.toBe(rows[0]);
  expect(received.rows).toBe(received.again);
  expect(received.mapped.get(received.rows)).toBe(received.rows);
  expect(received.set.has(received.rows)).toBe(true);
  expect(received.set.has(received)).toBe(true);
  expect(cloned.columns.has(received.rows)).toBe(true);
  expect(readTableColumns(received.rows)).toEqual(columns);
  expect(Object.keys(received.rows)).toEqual(['0']);
  expect(Object.keys(rows)).toEqual(['0']);
  expect(() => structuredClone(prepareTableClone({nested, unsupported: () => 1}))).toThrow();
});

test('validates all private envelope metadata before attaching any schema', () => {
  const first: unknown[] = [];
  const second: unknown[] = [];
  const columns = [{name: 'id', type: 'number', hasBlank: false}];
  const oversized = Array.from({length: MAX_TABLE_COLUMNS + 1});
  Object.defineProperty(oversized, 0, {
    get: () => {
      throw new Error('Do not parse oversized metadata.');
    }
  });
  expect(() =>
    restoreTableColumns({
      value: {first, second},
      dates: new Map(),
      columns: new Map([
        [first, columns],
        [second, oversized]
      ])
    })
  ).toThrow("column metadata isn't valid");
  expect(readTableColumns(first)).toBeUndefined();
  expect(() =>
    restoreTableColumns({value: first, columns: new Map([[second, columns]]), dates: new Map()})
  ).toThrow('must name an array in its value');
  expect(() =>
    restoreTableColumns({value: first, columns: new Map([[{}, columns]]), dates: new Map()})
  ).toThrow('must name an array in its value');
  expect(() =>
    restoreTableColumns({value: null, columns: new Map([[first, columns]]), dates: new Map()})
  ).toThrow('too many arrays');
  expect(() => restoreTableColumns({value: first, columns: []})).toThrow("envelope isn't valid");
  const wire = Object.assign([{id: null}], {columnTypes: columns});
  expect(restoreTableColumns(prepareTableClone(wire))).toBe(wire);
  expect(Object.keys(wire)).toEqual(['0']);
});

test('uses empty parser headers as text only when typed metadata is absent', () => {
  const parsed = Object.assign([], {columns: ['id', 'name']});
  expect(describeTableColumns(parsed)).toEqual([
    {name: 'id', type: 'text', hasBlank: false},
    {name: 'name', type: 'text', hasBlank: false}
  ]);
  expect(describeTableColumns(Object.assign([{id: 1}], {columns: ['ignored']}))).toEqual([
    {name: 'id', type: 'number', hasBlank: false}
  ]);
  const declared = attachTableColumns(parsed, [{name: 'id', type: 'number', hasBlank: true}]);
  expect(describeTableColumns(declared)).toEqual([{name: 'id', type: 'number', hasBlank: true}]);
  expect(() => readTableColumns(Object.assign([], {columns: [3]}))).toThrow(
    "parser column metadata isn't valid"
  );
  expect(() => readTableColumns(Object.assign([], {columns: [], columnTypes: 'bad'}))).toThrow(
    "column metadata isn't valid"
  );
  const oversized = Array.from({length: MAX_TABLE_COLUMNS + 1});
  Object.defineProperty(oversized, 0, {
    get: () => {
      throw new Error('Do not read an oversized parser header.');
    }
  });
  expect(() => readTableColumns(Object.assign([], {columns: oversized}))).toThrow(
    "parser column metadata isn't valid"
  );
});

test('leaves authored getters and opaque native tags to the native clone', () => {
  let reads = 0;
  const tagged = {
    get [Symbol.toStringTag]() {
      throw new Error('Native cloning does not read this tag.');
    }
  };
  const mapped = new Map<unknown, unknown>([['tagged', tagged]]);
  Object.defineProperty(mapped, Symbol.iterator, {
    value: () => {
      throw new Error('Native cloning does not call an authored Map iterator.');
    }
  });
  const graph = {
    get value() {
      reads++;
      return reads;
    },
    mapped
  };
  const received = restoreTableColumns(structuredClone(prepareTableClone(graph))) as typeof graph;
  expect(reads).toBe(1);
  expect(received.value).toBe(1);
  expect(received.mapped.get('tagged')).toEqual({});
});

test('keeps native values when a getter replaces a previously typed row array', () => {
  let reads = 0;
  const graph = {
    get replace() {
      graph.rows = [{n: ++reads}];
      return reads;
    },
    rows: attachTableColumns([{n: 0}], [{name: 'n', type: 'number', hasBlank: false}])
  };
  const received = restoreTableColumns(structuredClone(prepareTableClone(graph))) as typeof graph;
  expect(reads).toBe(1);
  expect(received.replace).toBe(1);
  expect(received.rows).toEqual([{n: 1}]);
});

test('omits every table hint when any part of the value graph contains an accessor', () => {
  const columns = [{name: 'n', type: 'number', hasBlank: false}] as const;
  let reads = 0;
  const graph = {
    before: attachTableColumns([], columns),
    get value() {
      return ++reads;
    },
    after: attachTableColumns([], columns)
  };
  const received = restoreTableColumns(structuredClone(prepareTableClone(graph))) as typeof graph;
  expect(reads).toBe(1);
  expect(received.value).toBe(1);
  expect(readTableColumns(received.before)).toBeUndefined();
  expect(readTableColumns(received.after)).toBeUndefined();
});

test('leaves parser header getters to native cloning before omitting every private hint', () => {
  let reads = 0;
  const headers = ['n'];
  Object.defineProperty(headers, 0, {
    enumerable: true,
    get: () => String(++reads)
  });
  const graph = {
    before: attachTableColumns([], [{name: 'n', type: 'number', hasBlank: false}]),
    rows: Object.assign([], {columns: headers})
  };
  const prepared = prepareTableClone(graph);
  const received = restoreTableColumns(structuredClone(prepared)) as typeof graph;
  expect(reads).toBe(1);
  expect(received.rows.columns).toEqual(['1']);
  expect(prepared.columns.size).toBe(0);
  expect(readTableColumns(received.before)).toBeUndefined();
});

test('omits hidden column-schema getters without evaluating any of them', () => {
  const reads = {name: 0, type: 0, hasBlank: 0};
  const column = {
    get name() {
      reads.name++;
      return 'n';
    },
    get type(): 'number' {
      reads.type++;
      return 'number';
    },
    get hasBlank() {
      reads.hasBlank++;
      return false;
    }
  };
  Object.defineProperty(column, 'name', {enumerable: false});
  const graph = {
    before: attachTableColumns([], [{name: 'n', type: 'number', hasBlank: false}]),
    rows: attachTableColumns([], [column])
  };
  const prepared = prepareTableClone(graph);
  const received = restoreTableColumns(structuredClone(prepared)) as typeof graph;
  expect(reads).toEqual({name: 0, type: 0, hasBlank: 0});
  expect(prepared.columns.size).toBe(0);
  expect(readTableColumns(received.before)).toBeUndefined();
  expect(readTableColumns(received.rows)).toBeUndefined();
});
