import {expect, test} from 'vitest';

import {parseSidebarPreference} from '#/lib/sidebarBootstrap.ts';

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
