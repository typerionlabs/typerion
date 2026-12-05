import {afterEach, expect, test, vi} from 'vitest';

import {
  readCopiedCellSizing,
  readFrameHeight,
  rememberCopiedCellSizing,
  rememberFrameHeight
} from '#/lib/frameHeights.ts';
import type {FrameHeightPlace} from '#/lib/frameHeights.ts';

/*
 * Constants.
 */

const PLACE: FrameHeightPlace = {
  kind: 'view',
  mode: 'read',
  page: '/notebook',
  cellName: 'glow',
  columnWidth: 640
};
const STORAGE_KEY = 'typerion:frame-heights';
const MAX_HEIGHTS = 200;

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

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

test('a frame reopens at the height it last drew at, at that width, and nowhere else', () => {
  rememberFrameHeight(PLACE, 374);

  expect(readFrameHeight(PLACE)).toBe(374);
  expect(readFrameHeight({...PLACE, columnWidth: 660})).toBe(374);
  expect(readFrameHeight({...PLACE, columnWidth: 320})).toBeUndefined();
  expect(readFrameHeight({...PLACE, page: '/another'})).toBeUndefined();
  expect(readFrameHeight({...PLACE, cellName: 'sky'})).toBeUndefined();
  expect(readFrameHeight({...PLACE, mode: 'edit'})).toBeUndefined();
  expect(readFrameHeight({...PLACE, kind: 'display'})).toBeUndefined();
});

test('past the cap, the heights met longest ago are dropped', () => {
  for (let index = 0; index <= MAX_HEIGHTS; index += 1) {
    rememberFrameHeight({...PLACE, cellName: `cell ${index}`}, 100 + index, index);
  }

  expect(readFrameHeight({...PLACE, cellName: 'cell 0'})).toBeUndefined();
  expect(readFrameHeight({...PLACE, cellName: 'cell 1'})).toBe(101);
  expect(readFrameHeight({...PLACE, cellName: `cell ${MAX_HEIGHTS}`})).toBe(100 + MAX_HEIGHTS);
});

test('a browser that refuses storage remembers nothing, and says nothing', () => {
  const warn = vi.spyOn(console, 'warn');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage is disabled.', 'SecurityError');
  });

  expect(() => rememberFrameHeight(PLACE, 374)).not.toThrow();
  expect(readFrameHeight(PLACE)).toBeUndefined();
  expect(warn).not.toHaveBeenCalled();
});

test('a stored value that isn’t heights is ignored and then replaced', () => {
  localStorage.setItem(STORAGE_KEY, '{"oops": "not a height"}');

  expect(readFrameHeight(PLACE)).toBeUndefined();
  rememberFrameHeight(PLACE, 120);
  expect(readFrameHeight(PLACE)).toBe(120);
});
