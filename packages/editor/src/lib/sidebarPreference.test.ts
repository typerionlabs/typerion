import {expect, test} from 'vitest';

import {parseSidebarPreference} from '#/lib/sidebarBootstrap.ts';
import {
  clampSidebarWidth,
  computeShouldCollapseSidebar,
  formatSidebarPreference
} from '#/lib/sidebarPreference.ts';

/*
 * Tests.
 */

test('a drag holds at the floor and snaps only after two thirds of that floor', () => {
  expect(clampSidebarWidth(78)).toBe(232);
  expect(computeShouldCollapseSidebar(78)).toBe(false);
  expect(computeShouldCollapseSidebar(76)).toBe(true);
  expect(clampSidebarWidth(500)).toBe(420);
  expect(clampSidebarWidth(301.6)).toBe(302);
});

test('a collapsed non-default width survives serialization and expansion', () => {
  const stored = formatSidebarPreference('closed', 420);
  expect(parseSidebarPreference(stored, 'open')).toEqual({sidebar: 'closed', width: 420});
});
