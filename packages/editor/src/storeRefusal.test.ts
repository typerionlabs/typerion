import {expect, test} from 'vitest';

import {retryUnlessRefused, StoreRefusal} from '#/storeRefusal.ts';

/*
 * Tests.
 */

test('a refusal is never retried, since it says it will not work', () => {
  expect(retryUnlessRefused(0, new StoreRefusal('This browser refuses to keep notebooks.'))).toBe(false);
});

test('any other failure is retried as TanStack Query would, three times', () => {
  const failure = new Error('A save was cut off.');
  expect([0, 1, 2, 3].map(count => retryUnlessRefused(count, failure))).toEqual([true, true, true, false]);
});
