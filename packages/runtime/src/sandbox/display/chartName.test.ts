import {describe, expect, test} from 'vite-plus/test';

import {computeAxesName} from '#/sandbox/display/chartName.ts';

/*
 * Tests.
 */

describe('computeAxesName', () => {
  test('names a chart by its value, then what it runs across, or plainly with neither', () => {
    expect(computeAxesName(' Day ', 'High (°C)')).toBe('Chart of High (°C) by Day');
    expect(computeAxesName('Day', '  ')).toBe('Chart of Day');
    expect(computeAxesName(undefined, undefined)).toBe('Chart');
  });
});
