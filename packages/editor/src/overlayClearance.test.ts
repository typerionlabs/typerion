import '#/index.css';
import {expect, test} from 'vitest';

import {OVERLAY_GAP_VARIABLE} from '#/overlayClearance.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Tests.
 */

test('the overlay gap variable is the token’s, and the page gives it a positive length', () => {
  expect(`var(${OVERLAY_GAP_VARIABLE})`).toBe(token.var('spacing.floating.gap'));
  const value = getComputedStyle(document.documentElement).getPropertyValue(OVERLAY_GAP_VARIABLE).trim();
  expect(value).toMatch(/^\d*\.?\d+rem$/);
  expect(Number.parseFloat(value)).toBeGreaterThan(0);
});
