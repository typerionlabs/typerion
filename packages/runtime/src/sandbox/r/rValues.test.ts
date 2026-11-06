import {describe, expect, test} from 'vite-plus/test';

import {readRValue, writeRInputs, writeRLiteral} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';

/*
 * Tests.
 */

describe('writeRLiteral', () => {
  test('writes a vector for values of one kind, a data frame for rows, and a list for the rest', () => {
    expect(writeRLiteral([1, null, 3])).toBe('c(1, NA, 3)');
    expect(writeRLiteral([1, 'a'])).toBe('list(1, "a")');
    expect(writeRLiteral([new Date(0), new Date(Number.NaN)])).toBe(
      'as.POSIXct(c("1970-01-01T00:00:00.000Z", NA), format = "%Y-%m-%dT%H:%M:%OSZ", tz = "UTC")'
    );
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

describe('readRValue', () => {
  test('reads a vector of one as its value, a data frame as rows, and leaves R code behind', () => {
    expect(readRValue(tag({t: 'num', v: [3]}))).toEqual({value: 3});
    expect(readRValue(tag({t: 'lgl', v: [true, null]}))).toEqual({value: [true, null]});
    expect(readRValue(tag({t: 'date', v: ['2026-11-06']}))).toEqual({value: new Date('2026-11-06')});
    expect(
      readRValue(
        tag({
          t: 'table',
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
