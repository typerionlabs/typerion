import {describe, expect, test} from 'vite-plus/test';

import {formatError, formatPreview} from '#/sandbox/formatValue.ts';
import {freezeOwnedData} from '#/sandbox/ownedData.ts';

/*
 * Tests.
 */

describe('formatPreview', () => {
  test('collapses deep, long and circular values to one short line', () => {
    const circular: {self?: unknown} = {};
    circular.self = circular;

    expect(formatPreview({a: {b: {c: 1}}})).toBe('{a: {b: [Object]}}');
    expect(formatPreview(Array.from({length: 25}, (_, index) => index))).toBe(
      '[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, … 5 more]'
    );
    expect(formatPreview(circular)).toBe('{self: [Circular]}');
    expect(formatPreview('x'.repeat(200))).toHaveLength(120);
  });

  test('names what crosses no message as itself', () => {
    expect(formatPreview(new Map([['a', 1]]))).toBe('Map(1) {"a" => 1}');
    expect(formatPreview(class Star {})).toBe('[class Star]');
    expect(formatPreview(10n)).toBe('10n');
  });
});

describe('formatError', () => {
  test('explains an actual frozen write with the ownership rule and fix', () => {
    const data = {n: 1};
    freezeOwnedData([data]);
    try {
      data.n = 2;
      throw new Error('The write should fail.');
    } catch (error) {
      const message = formatError(error, new Map());
      expect(message).toContain('TypeError:');
      expect(message).toContain(
        'Imported values belong to the cell that made them. Copy the value to change it.'
      );
    }
    expect(data.n).toBe(1);
  });

  test('explains a frozen write thrown by a view realm', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    try {
      const foreign = frame.contentWindow as unknown as typeof globalThis;
      const rows = foreign.Array.of(1);
      freezeOwnedData([rows]);
      try {
        rows.push(2);
        throw new Error('The write should fail.');
      } catch (error) {
        const message = formatError(error, new Map());
        expect(message).toContain('TypeError:');
        expect(message).toContain(
          'Imported values belong to the cell that made them. Copy the value to change it.'
        );
      }
      expect(rows).toEqual([1]);
    } finally {
      frame.remove();
    }
  });

  test("names a frame in a cell's module by its cell, and drops the runtime's own", () => {
    const error = new Error('boom');
    error.stack = [
      'Error: boom',
      '    at blob:http://sandbox.test/0f1e:2:7',
      `    at run (${window.location.origin}/runtime.ts:10:3)`
    ].join('\n');

    expect(formatError(error, new Map([['blob:http://sandbox.test/0f1e', 'circle']]))).toBe(
      'Error: boom\n    at cell:circle:2:7'
    );
  });

  test('describes a thrown value that is no error', () => {
    expect(formatError('nope', new Map())).toBe('Thrown: "nope"');
  });
});
