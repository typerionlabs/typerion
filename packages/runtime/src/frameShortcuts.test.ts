import {expect, test} from 'vitest';

import {consumeShortcutBudget} from '#/frameShortcuts.ts';
import type {ShortcutBudget} from '#/frameShortcuts.ts';

/*
 * Constants.
 */

const REQUEST_LIMIT = 10;
const WINDOW_MS = 1000;

/*
 * Tests.
 */

test('the first frame request starts a full window, which refuses excess until its exact expiry', () => {
  const firstRequestAt = 5000;
  const budget: ShortcutBudget = {startedAt: undefined, count: 0};
  for (let request = 0; request < REQUEST_LIMIT; request += 1) {
    expect(consumeShortcutBudget(budget, firstRequestAt)).toBe(true);
  }
  expect(consumeShortcutBudget(budget, firstRequestAt + WINDOW_MS - 1)).toBe(false);
  expect(consumeShortcutBudget(budget, firstRequestAt + WINDOW_MS)).toBe(true);
});

test('one focused frame cannot spend another frame’s request budget', () => {
  const first: ShortcutBudget = {startedAt: undefined, count: 0};
  const second: ShortcutBudget = {startedAt: undefined, count: 0};
  const requestedAt = 0;
  for (let request = 0; request < REQUEST_LIMIT; request += 1) {
    expect(consumeShortcutBudget(first, requestedAt)).toBe(true);
  }
  expect(consumeShortcutBudget(first, requestedAt)).toBe(false);
  for (let request = 0; request < REQUEST_LIMIT; request += 1) {
    expect(consumeShortcutBudget(second, requestedAt)).toBe(true);
  }
  expect(consumeShortcutBudget(second, requestedAt)).toBe(false);
});
