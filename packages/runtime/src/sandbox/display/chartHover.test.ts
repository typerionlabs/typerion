import {describe, expect, test} from 'vite-plus/test';

import {
  computeDecimalsByField,
  computeHoverDecimals,
  computeHoverName,
  formatHoverNumber
} from '#/sandbox/display/chartHover.ts';

/*
 * Tests.
 */

describe('computeHoverDecimals', () => {
  test('reads one decimal finer than an axis would label its spread', () => {
    // Highs from 1.5 °C to 33.2 °C: an axis labels whole degrees, so a hover reads tenths.
    expect(computeHoverDecimals([1.5, 11.425, 33.2])).toBe(1);
    expect(computeHoverDecimals([0.12, 0.31, 0.5])).toBe(3);
    // Whole numbers still read whole, as a rounded one keeps no trailing zero.
    expect(formatHoverNumber(38_041_754, computeHoverDecimals([38_041_754, 1_398_000_000]))).toBe('38041754');
  });

  test('reads a lone number by its own size, and keeps six places for none', () => {
    expect(computeHoverDecimals([11.425])).toBe(1);
    expect(computeHoverDecimals([])).toBe(6);
  });
});

describe('formatHoverNumber', () => {
  test('rounds without trailing zeros', () => {
    expect(formatHoverNumber(11.425, 1)).toBe('11.4');
    expect(formatHoverNumber(12, 1)).toBe('12');
  });
});

describe('computeDecimalsByField', () => {
  test('rounds each field by its own numbers', () => {
    const decimals = computeDecimalsByField([
      {'Mean of high': 11.425, Days: 4},
      {'Mean of high': 24.1, Days: 30}
    ]);
    expect(decimals.get('Mean of high')).toBe(1);
    expect(decimals.get('Days')).toBe(1);
  });
});

describe('computeHoverName', () => {
  test('reads a raw field name as words, and leaves an author’s label as written', () => {
    expect(computeHoverName('country')).toBe('Country');
    expect(computeHoverName('average_high')).toBe('Average high');
    expect(computeHoverName('High (°C)')).toBe('High (°C)');
    expect(computeHoverName('mpgCity')).toBe('mpgCity');
  });
});
