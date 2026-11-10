import {describe, expect, test} from 'vite-plus/test';

import {
  formatControlValue,
  formatExactNumber,
  formatReadableNumber,
  readLatinDigits,
  readNumberSymbols,
  toSuperscript
} from '#/numberText.ts';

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

describe('formatExactNumber', () => {
  test.each([
    [0, '0'],
    [-0, '-0'],
    [-0.000001, '-0.000001'],
    [999_999_999, '999999999'],
    [1e9, '1 × 10⁹'],
    [6.62607015e-34, '6.62607015 × 10⁻³⁴'],
    [1.2345678901234567, '1.2345678901234567']
  ] as const)('formats %s without losing its significant digits', (value, expected) => {
    expect(formatExactNumber(value, 'en-US')).toBe(expected);
  });

  test('localizes exact mantissas and reads non-Latin exponent digits', () => {
    expect(formatExactNumber(1.23456789e12, 'de-DE')).toBe('1,23456789 × 10¹²');
    expect(formatExactNumber(1.23456789e12, 'ar-EG')).toBe('١٫٢٣٤٥٦٧٨٩ × 10¹²');
  });
});

test('raises decimal digits and minus without changing surrounding text', () => {
  expect(toSuperscript('-102+x')).toBe('⁻¹⁰²+x');
});

describe('formatReadableNumber', () => {
  test.each([
    [0, '0'],
    [-0, '-0'],
    [1992, '1992'],
    [12_345.67, '12,346'],
    [1.23456, '1.23'],
    [0.00012345, '0.000123'],
    [1e-6, '0.000001'],
    [6.62607015e-34, '6.63 × 10⁻³⁴'],
    [1e9, '1 × 10⁹'],
    [5.972e24, '5.97 × 10²⁴'],
    [9.999e9, '1 × 10¹⁰'],
    [-9.9996e-7, '-1 × 10⁻⁶'],
    [Number.NEGATIVE_INFINITY, '-∞'],
    [Number.NaN, 'NaN']
  ] as const)('formats %s as readable prose', (value, expected) => {
    expect(formatReadableNumber(value, 'en-US')).toBe(expected);
  });

  test('localizes mantissas while keeping powers readable across numbering systems', () => {
    expect(formatReadableNumber(12_345.67, 'de-DE')).toBe('12.346');
    expect(formatReadableNumber(5.972e24, 'de-DE')).toBe('5,97 × 10²⁴');
    expect(formatReadableNumber(5.972e24, 'ar-EG')).toBe('٥٫٩٧ × 10²⁴');
  });

  test('keeps existing control and prose precision when exact values are interleaved', () => {
    expect([
      formatExactNumber(1.234567, 'en-US'),
      formatControlValue(1.234567, 'en-US'),
      formatReadableNumber(1.234567, 'en-US'),
      formatExactNumber(1.234567, 'de-DE'),
      formatControlValue(1.234567, 'de-DE'),
      formatReadableNumber(1.234567, 'de-DE'),
      formatExactNumber(1.234567, 'en-US'),
      formatControlValue(1.234567, 'en-US'),
      formatReadableNumber(1.234567, 'en-US')
    ]).toEqual(['1.234567', '1.235', '1.23', '1,234567', '1,235', '1,23', '1.234567', '1.235', '1.23']);
  });
});

describe('locale number readers', () => {
  test('reads decimal and group separators independently in consecutive locales', () => {
    expect(readNumberSymbols('en-US')).toEqual({decimal: '.', group: ','});
    expect(readNumberSymbols('de-DE')).toEqual({decimal: ',', group: '.'});
    expect(readNumberSymbols('en-US')).toEqual({decimal: '.', group: ','});
  });

  test('reads localized digits without changing signs, decimal marks or surrounding text', () => {
    expect(readLatinDigits('١٢٣٫٥ and 90', 'ar-EG')).toBe('123٫5 and 90');
    expect(readLatinDigits('१२३ and 90', 'hi-IN-u-nu-deva')).toBe('123 and 90');
    expect(readLatinDigits('-12.3e4', 'en-US')).toBe('-12.3e4');
    expect(readLatinDigits('٦٧٨', 'ar-EG')).toBe('678');
  });
});
