import {expect, test} from 'vite-plus/test';

import {describeComputedPythonShares, describeUnsharedName, describeUnsharedValue} from '#/shareHints.ts';

/*
 * Tests.
 */

test('names an unshared value without guessing how its owner should change', () => {
  expect(describeUnsharedName('settings', 'count')).toBe('Cell `settings` does not share `count`.');
});

test.each([
  ['ts', 'Cell `settings` does not share `count`. Export it from that cell to share it.'],
  ['py', 'Cell `settings` does not share `count`. Add it to that cell’s `__all__` to share it.']
] as const)('names the %s sharing instruction', (language, message) => {
  expect(describeUnsharedValue('settings', 'count', language)).toBe(message);
});

test('explains why computed Python shares cannot be checked', () => {
  expect(describeComputedPythonShares('settings')).toBe(
    'Cell `settings` computes its `__all__`, so the checker can’t tell which names it shares. Use a literal list or tuple of names.'
  );
});
