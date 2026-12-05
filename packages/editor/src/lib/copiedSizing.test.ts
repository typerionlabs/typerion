import {afterEach, expect, test} from 'vitest';

import {readCopiedCellSizing, rememberCopiedCellSizing} from '#/lib/copiedSizing.ts';

/*
 * Tests.
 */

afterEach(() => localStorage.clear());

test('copied chart sizing belongs only to its destination and unchanged source', () => {
  const cell = {
    name: 'weather',
    language: 'py',
    source: 'chart(weather)',
    shell: {html: '<div></div>', css: 'div {height: 240px}'}
  } as const;
  const origin = 'https://copy.example.test';
  const sizing = {display: [{fromWidth: 0, height: 240, slope: 0}]};
  rememberCopiedCellSizing(origin, cell, sizing);

  expect(readCopiedCellSizing(origin, cell)?.display).toEqual(sizing.display);
  expect(readCopiedCellSizing('https://other.example.test', cell)).toBeUndefined();
  expect(readCopiedCellSizing(origin, {...cell, name: 'another'})).toBeUndefined();
  expect(readCopiedCellSizing(origin, {...cell, source: 'chart(other)'})).toBeUndefined();
  expect(readCopiedCellSizing(origin, {...cell, language: 'r'})).toBeUndefined();
  expect(readCopiedCellSizing(origin, {...cell, shell: {...cell.shell, css: ''}})).toBeUndefined();
  expect(readCopiedCellSizing(origin, {...cell, shell: {...cell.shell, html: ''}})).toBeUndefined();
});
