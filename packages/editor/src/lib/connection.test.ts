import {afterEach, expect, test, vi} from 'vitest';

import {readConnectionSpeed} from '#/lib/connection.ts';

/*
 * Tests.
 */

afterEach(() => vi.unstubAllGlobals());

test("a connection is fast only when the browser says 4g and isn't saving data, and unknown when it doesn't say", () => {
  const speeds = [
    {effectiveType: '4g', saveData: false},
    {effectiveType: '4g', saveData: true},
    {effectiveType: '3g', saveData: false},
    undefined
  ].map(connection => {
    vi.stubGlobal('navigator', {connection});
    return readConnectionSpeed();
  });

  expect(speeds).toEqual(['fast', 'slow', 'slow', 'unknown']);
});
