import {formatControlValue} from '@typerionlabs/format/numbers';
import {describe, expect, test} from 'vitest';

import {formatControlInput, parseLocaleNumber} from '#/numberText.ts';

/*
 * Tests.
 */

describe('formatControlValue', () => {
  test('groups from five digits on, so a year reads whole', () => {
    expect(formatControlValue(1992, 'en-US')).toBe('1992');
    expect(formatControlValue(10_650, 'en-US')).toBe('10,650');
  });

  test('keeps four significant digits of a small value, so it never reads as zero', () => {
    expect(formatControlValue(0.000_123_45, 'en-US')).toBe('0.0001235');
  });

  test('writes a huge or tiny value as a power of ten, carrying a mantissa that rounds to ten', () => {
    expect(formatControlValue(5.972e24, 'en-US')).toBe('5.972 × 10²⁴');
    expect(formatControlValue(9.999_99e9, 'de-DE')).toBe('1 × 10¹⁰');
    expect(formatControlValue(-3e-8, 'en-US')).toBe('-3 × 10⁻⁸');
  });

  test('writes an endless value as the locale writes infinity, not as a power of ten', () => {
    expect(formatControlValue(Number.POSITIVE_INFINITY, 'en-US')).toBe('∞');
  });
});

describe('formatControlInput', () => {
  test("writes every digit, ungrouped, in the locale's decimal mark", () => {
    expect(formatControlInput(12_345.678_9, 'de-DE')).toBe('12345,6789');
  });
});

describe('parseLocaleNumber', () => {
  test("reads a number grouped and marked in the reader's locale", () => {
    expect(parseLocaleNumber('1.234,5', 'de-DE')).toBe(1234.5);
    expect(parseLocaleNumber('1 234,5', 'fr-FR')).toBe(1234.5);
    expect(parseLocaleNumber('١٢٣٫٥', 'ar-EG')).toBe(123.5);
  });

  test('reads back what an edit shows, an exponent and a pasted minus included', () => {
    expect(parseLocaleNumber(formatControlInput(5.972e24, 'de-DE'), 'de-DE')).toBe(5.972e24);
    expect(parseLocaleNumber('−4', 'en-US')).toBe(-4);
    expect(parseLocaleNumber('1_000', 'en-US')).toBe(1000);
  });

  test('refuses text that is no number', () => {
    expect(parseLocaleNumber('', 'en-US')).toBeUndefined();
    expect(parseLocaleNumber('ten', 'en-US')).toBeUndefined();
  });
});
