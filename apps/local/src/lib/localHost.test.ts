import {expect, test} from 'vitest';

import {createLocalHost} from '#/lib/localHost.ts';

/*
 * Tests.
 */

test("a library notebook's address names the definition asked for, and a constants set's opens at its top", () => {
  const {node} = createLocalHost(() => undefined).paths;

  expect(node?.('typerion:examples/stars', 'computeGlowColor')).toBe(
    '/examples/stars?definition=computeGlowColor'
  );
  expect(node?.('typerion:examples/stars', undefined)).toBe('/examples/stars');
  expect(node?.('typerion:constants/physics', 'speedOfLight')).toBe('/constants/physics');
  expect(node?.('typerion:examples/nowhere', 'name')).toBeUndefined();
});
