import {describe, expect, test} from 'vite-plus/test';

import {
  attachHover,
  computeDecimalsByField,
  computeHoverDecimals,
  computeHoverName,
  formatHoverDate,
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

  test('reads a zero, or a negative that rounds to one, as 0', () => {
    expect(formatHoverNumber(-0, 1)).toBe('0');
    expect(formatHoverNumber(-0.0004, 2)).toBe('0');
    expect(formatHoverNumber(-1.5, 1)).toBe('-1.5');
  });
});

describe('formatHoverDate', () => {
  test('uses the native-chart day words and keeps a moment in UTC', () => {
    expect(formatHoverDate(Date.UTC(2025, 0, 1))).toBe('Jan 01, 2025');
    expect(formatHoverDate(Date.UTC(2025, 0, 1, 0, 30))).toContain('12:30 AM');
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

describe('keyboard hover cursor', () => {
  test.each(['Escape', 'blur'] as const)(
    '%s dismisses the active mark and keeps the reading place',
    dismissal => {
      const root = document.createElement('div');
      root.innerHTML =
        '<svg width="180" height="60" viewBox="0 0 180 60"><circle cx="30" cy="30" r="4"/><circle cx="90" cy="30" r="4"/><circle cx="150" cy="30" r="4"/></svg>';
      const after = document.createElement('button');
      after.textContent = 'After the chart';
      document.body.append(root, after);
      const marks = [...root.querySelectorAll('circle')].map((shape, index) => {
        const box = shape.getBoundingClientRect();
        return {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          lines: [`Point ${index + 1}`],
          point: {series: 0, index},
          shape
        };
      });
      const hover = attachHover(root, () => marks, 'nearest', 'Three points');
      const press = (key: string) => root.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
      try {
        root.focus();
        press('Home');
        press('ArrowRight');
        expect(root.querySelector('[data-hover-said]')?.textContent).toBe('Point 2. 2 of 3.');

        if (dismissal === 'Escape') {
          press('Escape');
        } else {
          after.focus();
        }
        expect(hover.readStepped()).toBeUndefined();
        expect(root.querySelector('[data-hover-tip]')?.hasAttribute('hidden')).toBe(true);

        root.focus();
        press('ArrowRight');
        expect(root.querySelector('[data-hover-said]')?.textContent).toBe('Point 3. 3 of 3.');
        expect(hover.readStepped()?.point).toEqual({series: 0, index: 2});
      } finally {
        hover.dispose();
        root.remove();
        after.remove();
      }
    }
  );
});
