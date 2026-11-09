import {expect, test} from 'vitest';

import {createSourceEditorSpanMapper} from '#/lib/sourceCoordinates.ts';

/*
 * Tests.
 */

test('retains astral UTF-16 positions while removing preceding and enclosed CRLF pairs', () => {
  const mapSpan = createSourceEditorSpanMapper('🛰\r\npaper\r\ntail');
  expect(mapSpan({from: 4, to: 9})).toEqual({from: 3, to: 8});
  expect(mapSpan({from: 0, to: 15})).toEqual({from: 0, to: 13});
});

test('maps either half of a collapsed pair and the final empty span consistently', () => {
  const mapSpan = createSourceEditorSpanMapper('a\r\nb\r\nc');
  expect(mapSpan({from: 1, to: 2})).toEqual({from: 1, to: 1});
  expect(mapSpan({from: 2, to: 3})).toEqual({from: 1, to: 2});
  expect(mapSpan({from: 4, to: 7})).toEqual({from: 3, to: 5});
  expect(mapSpan({from: 7, to: 7})).toEqual({from: 5, to: 5});
});

test('keeps offsets for separate CR and LF line breaks', () => {
  const mapSpan = createSourceEditorSpanMapper('a\rb\nc');
  expect(mapSpan({from: 2, to: 5})).toEqual({from: 2, to: 5});
});
