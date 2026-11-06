import {expect, test} from 'vitest';

import {readPort} from '#/lib/origins.ts';

/*
 * Tests.
 */

test("a URL's port is the one it names, or HTTP's own when it names none", () => {
  expect(readPort(new URL('http://127.0.0.1:5280/'))).toBe(5280);
  expect(readPort(new URL('http://127.0.0.1/'))).toBe(80);
});
