import {describe, expect, test} from 'vite-plus/test';

import {readTransportPick} from '#/sandbox/pickTransport.ts';
import {computeRSharedType, readRValue, writeRInputs, writeRLiteral} from '#/sandbox/r/rValues.ts';
import type {RJsNode, RPickCache} from '#/sandbox/r/rValues.ts';
import {
  attachTableColumns,
  prepareTableClone,
  readTableColumns,
  restoreTableColumns
} from '#/sandbox/tableColumns.ts';

/*
 * Tests.
 */

describe('writeRLiteral', () => {
  test('writes a vector for values of one kind, a data frame for rows, and a list for the rest', () => {
    expect(writeRLiteral([1, null, 3])).toBe('c(1, NA, 3)');
    expect(writeRLiteral([1, 'a'])).toBe('list(1, "a")');
    expect(writeRLiteral([Number.NaN, Number.POSITIVE_INFINITY, 2n])).toBe('c(NaN, Inf, 2)');
  });

  test('builds a data frame as R stores one, keeping every column whatever its name or kinds', () => {
    expect(
      writeRLiteral([
        {'row.names': 1, v: 1},
        {'row.names': 2, v: 'a'}
      ])
    ).toBe(
      'structure(list(c(1, 2), list(1, "a")), names = c("row.names", "v"), class = "data.frame", row.names = c(NA, -2L))'
    );
    expect(writeRLiteral([{}, {}])).toBe(
      'structure(list(), names = character(0), class = "data.frame", row.names = c(NA, -2L))'
    );
  });

  test('recognizes rows independently of record key insertion order', () => {
    const rows = attachTableColumns(
      [
        {ok: true, missing: null},
        {missing: 'kept', ok: false}
      ],
      [
        {name: 'ok', type: 'boolean', hasBlank: false},
        {name: 'missing', type: 'text', hasBlank: true}
      ]
    );
    expect(writeRLiteral(rows)).toBe(
      'structure(list(c(TRUE, FALSE), c(NA, "kept")), names = c("ok", "missing"), class = "data.frame", row.names = c(NA, -2L))'
    );
  });

  test('keeps every string and name as text, so none can be read as R code', () => {
    expect(writeRLiteral('") ; system("x')).toBe('"\\") ; system(\\"x"');
    expect(writeRLiteral('a\\b\n\u0001')).toBe('"a\\\\b\\n\\u0001"');
    expect(writeRLiteral({'': 1, if: 2, '...': 3, 'x`) + y': 4})).toBe(
      'structure(list(1, 2, 3, 4), names = c("", "if", "...", "x`) + y"))'
    );
  });

  test("refuses what R can't hold: a NUL character, or a value nested past its depth", () => {
    expect(() => writeRLiteral('a\u0000b')).toThrow("R can't hold a string with the NUL character");
    expect(() => writeRLiteral({'a\u0000': 1})).toThrow("R can't hold a string with the NUL character");
    expect(() => writeRLiteral([[[[[[[[1]]]]]]]])).toThrow('R reads a value nested at most 6 deep');
  });
});

describe('writeRInputs', () => {
  test('counts how deep each value nests from the value, not from what holds it', () => {
    expect(
      writeRInputs({
        'cell.given': {language: 'typescript', values: {x: {a: {b: {c: {d: 1}}}}}, leftBehind: {}}
      })
    ).toBe(
      'structure(list(structure(list("typescript", structure(list(structure(list(structure(list(structure(list(structure(list(1), names = c("d"))), names = c("c"))), names = c("b"))), names = c("a"))), names = c("x")), structure(list(), names = character(0))), names = c("language", "values", "leftBehind"))), names = c("cell.given"))'
    );
  });
});

test('R shared types retain empty and all-null columns, factor levels and list-column shapes', () => {
  const frame = (values: readonly unknown[]) =>
    tag({
      t: 'table',
      count: values.length,
      names: ['body name', 'mass', 'kind', 'detail'],
      columns: [
        {t: 'chr', v: values},
        {t: 'num', v: values},
        {t: 'factor', v: values, levels: ['small', 'big']},
        {t: 'array', values: values.map(() => ({t: 'object', names: ['n'], values: [{t: 'num', v: [3]}]}))}
      ]
    });
  expect(computeRSharedType(frame([]))).toBe(
    '{"body name":string;"mass":number;"kind":"small"|"big";"detail":unknown}[]'
  );
  expect(computeRSharedType(frame([null]))).toBe(
    '{"body name":string|null;"mass":number|null;"kind":"small"|"big"|null;"detail":{"n":number}}[]'
  );
  expect(computeRSharedType(tag({t: 'factor', v: ['small', 'big'], levels: ['small', 'big']}))).toBe(
    '("small"|"big")[]'
  );
});

test('R row types omit a list column when one native-only member prevents it from crossing', () => {
  const frame = tag({
    t: 'table',
    count: 2,
    names: ['models'],
    columns: [{t: 'array', values: [{t: 'r'}, {t: 'num', v: [3]}]}]
  });
  expect(readRValue(frame)).toEqual({value: [{}, {}]});
  expect(computeRSharedType(frame)).toBe('Record<string,never>[]');
});

test.each([
  ['a range with no axis', {t: 'null'}, {kind: ['range'], range: [2, 5]}, 'Pick<number>'],
  [
    'a category axis of words, before any pick',
    {
      t: 'object',
      names: ['kind', 'channel', 'title', 'categories', 'isOrdered'],
      values: [
        {t: 'chr', v: ['category']},
        {t: 'chr', v: ['color']},
        {t: 'chr', v: ['Kind']},
        {t: 'chr', v: ['rain', 'sun']},
        {t: 'lgl', v: [false]}
      ]
    },
    {kind: ['all']},
    'Pick<string>'
  ]
])('a shared pick along %s is typed by what it holds, picked or not', (_name, axis, part, type) => {
  const partNode =
    'range' in part
      ? {
          t: 'object',
          names: ['kind', 'range'],
          values: [
            {t: 'chr', v: part.kind},
            {t: 'num', v: part.range}
          ]
        }
      : {t: 'object', names: ['kind'], values: [{t: 'chr', v: part.kind}]};
  const node = tag({
    t: 'pick',
    id: 1,
    data: {t: 'object', names: ['kind', 'axis', 'part'], values: [{t: 'chr', v: ['axis']}, axis, partNode]}
  });
  expect(computeRSharedType(node)).toBe(`import('typerion:view').${type}`);
});

test('a shared pick whose data is no pick keeps the type no reader can misuse', () => {
  expect(computeRSharedType(tag({t: 'pick', id: 1, data: {t: 'chr', v: ['not a pick']}}))).toBe('unknown');
});

describe('readRValue', () => {
  test('retains raw bytes and their type independently of vector length', () => {
    for (const bytes of [[], [0, 128, 255]]) {
      const node = tag({t: 'bytes', v: bytes});
      expect(readRValue(node)).toEqual({value: Uint8Array.from(bytes)});
      expect(computeRSharedType(node)).toBe('Uint8Array');
    }
  });

  test('distinguishes NaN positions from missing numeric values in values and declarations', () => {
    const values = tag({t: 'num', v: [null, null, 1], nan: [1]});
    expect(readRValue(values)).toEqual({value: [Number.NaN, null, 1]});
    expect(computeRSharedType(values)).toBe('(number|null)[]');
    const scalar = tag({t: 'num', v: [null], nan: [1]});
    expect(readRValue(scalar)).toEqual({value: Number.NaN});
    expect(computeRSharedType(scalar)).toBe('number');
  });

  test('keeps a singleton matrix row as an array in its value and declaration', () => {
    const row = tag({t: 'num', v: [42], shape: 'array'});
    expect(readRValue(row)).toEqual({value: [42]});
    expect(computeRSharedType(row)).toBe('(number)[]');
  });

  test('refuses repeated frame names before overwriting a row member', () => {
    const frame = tag({
      t: 'table',
      count: 1,
      names: ['x', 'x'],
      columns: [
        {t: 'num', v: [1]},
        {t: 'num', v: [2]}
      ]
    });
    expect(() => readRValue(frame)).toThrow('`x`');
  });

  test('decodes an aliased native pick only through its checked tagged data', () => {
    const node = tag({
      t: 'pick',
      id: 1,
      data: {
        t: 'object',
        names: ['kind', 'axis', 'part'],
        values: [
          {t: 'chr', v: ['axis']},
          {t: 'null'},
          {
            t: 'object',
            names: ['kind', 'range', 'open'],
            values: [
              {t: 'chr', v: ['range']},
              {t: 'num', v: [2, 5]},
              {t: 'chr', v: ['end']}
            ]
          }
        ]
      }
    });
    const picks: RPickCache = new Map();
    const first = readRValue(node, 0, undefined, picks);
    const second = readRValue(structuredClone(node), 0, undefined, picks);
    expect(first?.value).toBe(second?.value);
    expect(first?.value).toBeDefined();
  });

  test('accepts aliased category payloads within the shared pick budget', () => {
    const categoryCount = 100_001;
    const categories = Array.from({length: categoryCount}, (_, index) => index);
    const node = tag({
      t: 'pick',
      id: 1,
      data: {
        t: 'object',
        names: ['kind', 'axis', 'part'],
        values: [
          {t: 'chr', v: ['axis']},
          {
            t: 'object',
            names: ['kind', 'channel', 'title', 'categories', 'isOrdered'],
            values: [
              {t: 'chr', v: ['category']},
              {t: 'chr', v: ['x']},
              {t: 'chr', v: ['Value']},
              {t: 'num', v: categories},
              {t: 'lgl', v: [false]}
            ]
          },
          {t: 'object', names: ['kind'], values: [{t: 'chr', v: ['all']}]}
        ]
      }
    });
    const picks: RPickCache = new Map();
    const first = readRValue(node, 0, undefined, picks);
    const second = readRValue(structuredClone(node), 0, undefined, picks);
    const data = readTransportPick(second?.value);
    if (data?.kind !== 'axis' || data.axis?.kind !== 'category') {
      throw new Error('The native category pick lost its metadata.');
    }
    expect(data.axis.categories.at(-1)).toBe(categoryCount - 1);
    expect(second?.value).toBe(first?.value);
  });

  test('rejects conflicting payloads without replacing a valid cached identity', () => {
    const data = (end: number) => ({
      t: 'object',
      names: ['kind', 'axis', 'part'],
      values: [
        {t: 'chr', v: ['axis']},
        {t: 'null'},
        {
          t: 'object',
          names: ['kind', 'range', 'open'],
          values: [
            {t: 'chr', v: ['range']},
            {t: 'num', v: [2, end]},
            {t: 'chr', v: ['end']}
          ]
        }
      ]
    });
    const picks: RPickCache = new Map();
    const original = tag({t: 'pick', id: 1, data: data(5)});
    const conflict = tag({t: 'pick', id: 1, data: data(6)});
    const first = readRValue(original, 0, undefined, picks);
    expect(() => readRValue(conflict, 0, undefined, picks)).toThrow('conflicting payloads');
    expect(readRValue(structuredClone(original), 0, undefined, picks)?.value).toBe(first?.value);
  });

  test('rejects a nested pending identity and removes its incomplete cache entry', () => {
    const picks: RPickCache = new Map();
    const nested = tag({t: 'pick', id: 1, data: {t: 'pick', id: 1, data: {t: 'null'}}});
    expect(() => readRValue(nested, 0, undefined, picks)).toThrow('recursive or incomplete identity');
    expect(picks.has(1)).toBe(false);
  });

  test('reads a vector of one as its value, a data frame as rows, and leaves R code behind', () => {
    expect(readRValue(tag({t: 'num', v: [3]}))).toEqual({value: 3});
    expect(readRValue(tag({t: 'lgl', v: [true, null]}))).toEqual({value: [true, null]});
    expect(readRValue(tag({t: 'date', v: ['2026-11-06']}))).toEqual({value: new Date('2026-11-06')});
    expect(
      readRValue(
        tag({
          t: 'table',
          count: 2,
          names: ['n', 'model'],
          columns: [{t: 'num', v: [1, 2]}, {t: 'r'}]
        })
      )
    ).toEqual({value: [{n: 1}, {n: 2}]});
    expect(readRValue(tag({t: 'named', names: ['a'], value: {t: 'chr', v: ['x']}}))).toEqual({
      value: {a: 'x'}
    });
    expect(
      readRValue(tag({t: 'object', names: ['keep', 'code'], values: [{t: 'num', v: [1]}, {t: 'r'}]}))
    ).toEqual({value: {keep: 1}});
    expect(readRValue(tag({t: 'r'}))).toBeUndefined();
  });

  test('preserves rows when a frame has no readable columns and bounds synthesized rows', () => {
    expect(readRValue(tag({t: 'table', count: 2, names: [], columns: []}))).toEqual({
      value: [{}, {}]
    });
    expect(readRValue(tag({t: 'table', count: 2, names: ['model'], columns: [{t: 'r'}]}))).toEqual({
      value: [{}, {}]
    });
    expect(() => readRValue(tag({t: 'table', count: 2 ** 32, names: [], columns: []}))).toThrow(
      'more rows than a JavaScript array can hold'
    );
    expect(() => readRValue(tag({t: 'table', count: -1, names: [], columns: []}))).toThrow(
      'nonnegative integer row count'
    );
    expect(() =>
      readRValue(tag({t: 'table', count: 2, names: ['n'], columns: [{t: 'num', v: [1]}]}))
    ).toThrow('does not match its row count');
  });

  test('preserves known empty R columns through the worker-facing JavaScript value', () => {
    const columns = [
      {name: 'number', type: 'number', hasBlank: false},
      {name: 'date', type: 'date', hasBlank: false},
      {name: 'ok', type: 'boolean', hasBlank: false}
    ];
    const empty = readRValue(
      tag({
        t: 'table',
        count: 0,
        names: ['number', 'date', 'ok'],
        columns: [
          {t: 'num', v: []},
          {t: 'date', v: []},
          {t: 'lgl', v: []}
        ]
      })
    )?.value;
    if (!Array.isArray(empty)) {
      throw new Error('An empty R frame must remain rows.');
    }
    expect(Object.keys(empty)).toEqual([]);
    const cloned = restoreTableColumns(structuredClone(prepareTableClone(empty)));
    if (!Array.isArray(cloned)) {
      throw new Error('Transport must restore the R rows, not expose its private envelope.');
    }
    expect(readTableColumns(cloned)).toEqual(columns);
  });

  test('retains empty, missing and populated list columns without shifting unsupported members', () => {
    const empty = readRValue(
      tag({
        t: 'table',
        count: 0,
        names: ['items', 'object'],
        columns: [
          {t: 'array', values: []},
          {t: 'array', values: []}
        ]
      })
    )?.value as unknown[];
    expect(readTableColumns(empty)).toEqual([
      {name: 'items', type: 'other', hasBlank: false},
      {name: 'object', type: 'other', hasBlank: false}
    ]);
    const rows = readRValue(
      tag({
        t: 'table',
        count: 2,
        names: ['items', 'object', 'unsupported'],
        columns: [
          {t: 'array', values: [{t: 'array', values: [{t: 'num', v: [1]}]}, {t: 'null'}]},
          {t: 'array', values: [{t: 'object', names: ['ok'], values: [{t: 'lgl', v: [true]}]}, {t: 'null'}]},
          {t: 'array', values: [{t: 'num', v: [2]}, {t: 'r'}]}
        ]
      })
    )?.value as unknown[];
    expect(rows).toEqual([
      {items: [1], object: {ok: true}},
      {items: null, object: null}
    ]);
    expect(Object.keys(rows)).toEqual(['0', '1']);
    expect(readTableColumns(rows)).toEqual([
      {name: 'items', type: 'other', hasBlank: true},
      {name: 'object', type: 'other', hasBlank: true}
    ]);
    expect(writeRLiteral(rows)).toContain('list(list(1), NULL)');
    expect(writeRLiteral(empty)).toContain('list(list(), list())');
    expect(
      writeRLiteral(attachTableColumns([{items: null}], [{name: 'items', type: 'other', hasBlank: true}]))
    ).toContain('rep(list(NULL), 1)');
  });
});

/*
 * Helpers.
 */

/** A tagged value as webR's `toJs` gives the list `to_js` made. */
function tag(members: Readonly<Record<string, unknown>>): RJsNode {
  const names = Object.keys(members);
  return {
    type: 'list',
    names,
    values: names.map(name => {
      const member = members[name];
      if (Array.isArray(member)) {
        return member.every(item => typeof item === 'object' && item !== null)
          ? {type: 'list', names: null, values: member.map(item => tag(item as Record<string, unknown>))}
          : {type: 'vector', names: null, values: member};
      }
      return typeof member === 'object' && member !== null
        ? tag(member as Record<string, unknown>)
        : {type: 'character', names: null, values: [member]};
    })
  };
}
