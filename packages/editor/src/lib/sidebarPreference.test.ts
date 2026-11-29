import {expect, test} from 'vitest';

import {
  clampSidebarWidth,
  computeShouldCollapseSidebar,
  formatSidebarPreference,
  parseSidebarPreference
} from '#/lib/sidebarPreference.ts';

/*
 * Tests.
 */

test.each(['open', 'closed'] as const)('legacy %s keeps its choice with the narrower default', sidebar => {
  expect(parseSidebarPreference(sidebar, 'closed')).toEqual({sidebar, width: 288});
});

test.each([
  {stored: 'open:232', sidebar: 'open', width: 232},
  {stored: 'closed:420', sidebar: 'closed', width: 420},
  {stored: 'open:100', sidebar: 'open', width: 232},
  {stored: 'open:999', sidebar: 'open', width: 420},
  {stored: 'open:NaN', sidebar: 'closed', width: 288},
  {stored: undefined, sidebar: 'closed', width: 288}
])('restores $stored without an out-of-range column', ({stored, sidebar, width}) => {
  expect(parseSidebarPreference(stored, 'closed')).toEqual({sidebar, width});
});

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
