import {expect, test} from 'vitest';

import {parseTsrsArgs} from '#/tsrs/tsrsArgs.ts';

/*
 * Tests.
 */

test('with no arguments, the build vendors its files', () => {
  expect(parseTsrsArgs([])).toBe('vendor');
});

test('`--check` compares instead of writing', () => {
  expect(parseTsrsArgs(['--check'])).toBe('check');
});

test('an unknown flag throws, so a typo never rewrites the vendored files', () => {
  expect(() => parseTsrsArgs(['--bogus'])).toThrow();
});

test('a positional argument throws', () => {
  expect(() => parseTsrsArgs(['check'])).toThrow();
});
