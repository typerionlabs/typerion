import {expect, test} from 'vitest';

import {checkDevServing} from '#/devServers.ts';

/*
 * Tests.
 */

test('tailnet dev refuses to start without a separate sandbox host and names the local alternative', () => {
  expect(() => checkDevServing('tailnet')).toThrow(/separate HTTPS hostname.*bun run dev/);
});
