import {markCalendarDate} from '@typerionlabs/format/temporal';
import {describe, expect, test} from 'vite-plus/test';

import {signal} from '#/sandbox/signals.ts';
import {formatTextValue} from '#/sandbox/textFormatting.ts';

/*
 * Tests.
 */

describe('formatTextValue', () => {
  test('interpolates calendar days and clocks without a local timezone', () => {
    const day = markCalendarDate(new Date('2026-11-03'));
    expect(formatTextValue(day, 'en-US')).toBe('11/3/2026');
    expect(formatTextValue({__typerionTime: '23:45:12.123456'})).toBe('23:45:12.123456');
  });

  test('keeps literal prose, empty values and boolean words', () => {
    expect([null, undefined, '', '<b>literal</b>', true, false].map(value => formatTextValue(value))).toEqual(
      ['', '', '', '<b>literal</b>', 'true', 'false']
    );
  });

  test('uses the reader locale for bigints and dates', () => {
    const date = new Date('2026-01-02T12:34:56Z');
    expect(formatTextValue(12345678901234567890n, 'de-DE')).toBe('12.345.678.901.234.567.890');
    expect(formatTextValue(date, 'de-DE')).toBe(date.toLocaleString('de-DE'));
  });

  test('reads only branded signals and uses the bounded preview for undeclared values', () => {
    const value = signal<string | undefined>('first');
    expect(formatTextValue(value)).toBe('first');
    value.set(undefined);
    expect(formatTextValue(value)).toBe('');
    const imitation = {
      get: () => {
        throw new Error('Not a signal.');
      }
    };
    expect(formatTextValue(imitation)).toContain('get:');
    expect(formatTextValue({message: 'hello'})).toBe('{message: "hello"}');
  });
});
