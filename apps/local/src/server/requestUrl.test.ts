import {afterEach, expect, test, vi} from 'vitest';

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test('the configured HTTPS tailnet survives a plain-HTTP proxy hop without changing loopback URLs', async () => {
  // Config is read at startup, so each setting needs a fresh module.
  vi.stubEnv('TYPERION_TAILNET_URL', 'https://mac.tail1234.ts.net');
  const {computeAppRequestUrl} = await import('#/server/requestUrl.ts');
  expect(computeAppRequestUrl('http://mac.tail1234.ts.net:5380/examples/stars').href).toBe(
    'https://mac.tail1234.ts.net:5380/examples/stars'
  );
  expect(computeAppRequestUrl('http://127.0.0.1:5380/examples/stars').href).toBe(
    'http://127.0.0.1:5380/examples/stars'
  );
});

test('an unconfigured tailnet cannot change a request scheme', async () => {
  vi.stubEnv('TYPERION_TAILNET_URL', undefined);
  // Config is read at startup, so each setting needs a fresh module.
  const {computeAppRequestUrl} = await import('#/server/requestUrl.ts');
  expect(computeAppRequestUrl('http://mac.tail1234.ts.net:5380/examples/stars').protocol).toBe('http:');
});
