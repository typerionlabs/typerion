import {afterEach, expect, test, vi} from 'vitest';

import {createLocalHost} from '#/lib/localHost.ts';

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("a library notebook's address names the definition asked for, and a constants set's opens at its top", () => {
  const {node} = createLocalHost(() => undefined).paths;

  expect(node?.('typerion:examples/stars', 'computeGlowColor')).toBe(
    '/examples/stars?definition=computeGlowColor'
  );
  expect(node?.('typerion:examples/stars', undefined)).toBe('/examples/stars');
  expect(node?.('typerion:constants/physics', 'speedOfLight')).toBe('/constants/physics');
  expect(node?.('typerion:examples/nowhere', 'name')).toBeUndefined();
});

test('beside-app finds the runtime files origin from the page’s own port, on the app’s loopback name only', () => {
  vi.stubEnv('VITE_RUNTIME_FILES_ORIGIN', 'beside-app');
  expect(createLocalHost(() => undefined).runtimeFilesOrigin).toBeUndefined();

  vi.stubGlobal('window', {location: {href: 'http://127.0.0.1:6000/drafts/abc/edit'}});
  expect(createLocalHost(() => undefined).runtimeFilesOrigin).toBe('http://runtime.localhost:6002');

  vi.stubGlobal('window', {location: {href: 'https://mac.tail1234.ts.net:6000/'}});
  expect(createLocalHost(() => undefined).runtimeFilesOrigin).toBeUndefined();
});
