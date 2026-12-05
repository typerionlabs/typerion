import {afterEach, expect, test, vi} from 'vitest';

import {readFrameHeight, rememberFrameHeight} from '#/lib/frameHeights.ts';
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
