import {expect, test} from 'vitest';

import {computeLocalServerEnv} from '#/devServers.ts';
import type {ServedTailnet} from '#/tailnet/tailnetServing.ts';

/*
 * Tests.
 */

test('only a served local tailnet enables cookie-free port isolation, overriding inherited settings', () => {
  const env = {PATH: '/bin', VITE_SANDBOX_SEPARATION: 'cookie-free-port'};
  expect(computeLocalServerEnv(env, undefined)).toEqual({PATH: '/bin', VITE_SANDBOX_SEPARATION: 'host'});
  const served: ServedTailnet = {
    url: 'https://mac.tail1234.ts.net',
    env: {TYPERION_TAILNET_URL: 'https://mac.tail1234.ts.net'},
    rows: '',
    loopbackUrls: [],
    stop: () => Promise.resolve()
  };
  expect(computeLocalServerEnv({...env, VITE_SANDBOX_SEPARATION: 'host'}, served)).toEqual({
    PATH: '/bin',
    TYPERION_TAILNET_URL: served.url,
    VITE_SANDBOX_SEPARATION: 'cookie-free-port'
  });
});
