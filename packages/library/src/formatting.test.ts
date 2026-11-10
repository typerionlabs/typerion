import {describe, expect, test} from 'vite-plus/test';

import {formatUnit, joinUnit} from '#/formatting.ts';

/*
 * Tests.
 */

describe('formatUnit', () => {
  test.each([
    ['1', ''],
    ['deg', '°'],
    ["'", '′'],
    ["''", '″'],
    ['Cel', '°C'],
    ['[degF]', '°F'],
    ['W/(m2.K4)', 'W/(m²·K⁴)'],
    ['m/s2', 'm/s²'],
    ['[foo]-12', '[foo]⁻¹²'],
    ['unfamiliar', 'unfamiliar'],
    ['toString', 'toString']
  ])('formats %s as %s', (ucum, expected) => {
    expect(formatUnit(ucum)).toBe(expected);
  });
});

test('joins plane angles without a space and other units with one', () => {
  expect(joinUnit('12', '')).toBe('12');
  expect(joinUnit('12', '°')).toBe('12°');
  expect(joinUnit('12', '′')).toBe('12′');
  expect(joinUnit('12', '°C')).toBe('12 °C');
});
