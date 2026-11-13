import {expect, test} from 'vitest';

import {computeFrozenColumns} from '#/useTableFreeze.ts';

/*
 * Constants.
 */

const COLUMNS = ['name', 'mass', 'radius', 'moons'].map((name, index) => ({
  column: {name, align: 'start' as const},
  index
}));

/*
 * Tests.
 */

test('pins keep reader order and original value indices while other columns keep notebook order', () => {
  const pinned = computeFrozenColumns(COLUMNS, ['radius', 'mass']);

  expect(pinned.frozen).toEqual(['radius', 'mass']);
  expect(pinned.columns.map(({column, index}) => [column.name, index])).toEqual([
    ['radius', 2],
    ['mass', 1],
    ['name', 0],
    ['moons', 3]
  ]);
  expect(computeFrozenColumns(COLUMNS, []).columns).toEqual(COLUMNS);
});

test('hiding a pin takes no offset, and showing it restores its pin order without losing its values', () => {
  const pins = ['radius', 'mass'];
  const hidden = computeFrozenColumns(
    COLUMNS.filter(({column}) => column.name !== 'radius'),
    pins
  );

  expect(hidden.frozen).toEqual(['mass']);
  expect(hidden.columns.map(({index}) => index)).toEqual([1, 0, 3]);
  const restored = computeFrozenColumns(COLUMNS, pins);
  expect(restored.frozen).toEqual(['radius', 'mass']);
  expect(restored.columns.map(({index}) => index)).toEqual([2, 1, 0, 3]);
});
