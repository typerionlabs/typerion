import {afterEach, expect, test} from 'vitest';

import {readFrameTheme} from '#/lib/colorScheme.ts';

/*
 * Tests.
 */

afterEach(() => {
  document.documentElement.classList.remove('dark', 'light');
});

test("a page the design system pins to a scheme paints its frames in that scheme, whatever the system's", () => {
  document.documentElement.classList.add('dark');
  expect(readFrameTheme()).toBe('dark');

  document.documentElement.classList.replace('dark', 'light');
  expect(readFrameTheme()).toBe('light');
});
