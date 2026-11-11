import {expect, test} from 'vitest';

import {formatFileSize, roundFileSize} from '#/fileSize.ts';

/*
 * Tests.
 */

test('a size reads as a file browser shows it', () => {
  expect(formatFileSize(1)).toBe('1 byte');
  expect(formatFileSize(999)).toBe('999 bytes');
  expect(formatFileSize(2_000)).toBe('2 KB');
  expect(formatFileSize(2_460_000)).toBe('2.5 MB');
  expect(formatFileSize(48_213)).toBe('48 KB');
  expect(formatFileSize(999_950)).toBe('1 MB');
});

test('a size rounds to the step it is shown at, so a limit judged on it agrees with what is shown', () => {
  expect(roundFileSize(2_050_000)).toBe(2_000_000);
  expect(roundFileSize(2_050_001)).toBe(2_100_000);
  expect(formatFileSize(9_950)).toBe('9.9 KB');
  expect(roundFileSize(48_213)).toBe(48_000);
  expect(roundFileSize(999_950)).toBe(1_000_000);
  expect(roundFileSize(999)).toBe(999);
});
