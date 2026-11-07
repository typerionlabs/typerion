import {expect, test} from 'vitest';

import {computeAllowedHosts, computeStorybookCors, computeStorybookSecurity, readTailnet} from '#/tailnet.ts';

/*
 * Constants.
 */

const SETTING = 'TYPERION_TAILNET_URL';

/*
 * Tests.
 */

test('no setting serves no tailnet', () => {
  expect(readTailnet({})).toBeUndefined();
  expect(readTailnet({[SETTING]: ''})).toBeUndefined();
});

test("a tailnet name's URL reads as its scheme and name, with or without a trailing slash", () => {
  expect(readTailnet({[SETTING]: 'https://mac.tail1234.ts.net'})).toEqual({
    protocol: 'https:',
    hostname: 'mac.tail1234.ts.net'
  });
  expect(readTailnet({[SETTING]: 'http://mac.tail1234.ts.net/'})).toEqual({
    protocol: 'http:',
    hostname: 'mac.tail1234.ts.net'
  });
});

test('anything else throws, so a typo never widens what the servers answer', () => {
  for (const setting of [
    'https://100.64.0.1',
    'https://mac',
    'https://mac.tail1234.ts.net:5380',
    'https://mac.tail1234.ts.net/app',
    'https://Mac.tail1234.ts.net',
    'https://mac.tail1234.ts.net.',
    'https://user@mac.tail1234.ts.net',
    'ftp://mac.tail1234.ts.net',
    'mac.tail1234.ts.net'
  ]) {
    expect(() => readTailnet({[SETTING]: setting}), setting).toThrow(SETTING);
  }
});

test('a server allows the tailnet name only while one is served', () => {
  expect(computeAllowedHosts(undefined)).toEqual([]);
  expect(computeAllowedHosts({protocol: 'https:', hostname: 'mac.tail1234.ts.net'})).toEqual([
    'mac.tail1234.ts.net'
  ]);
});

test('a Storybook lets other origins embed and message it only while the tailnet is served', () => {
  expect(computeStorybookSecurity(undefined)).toEqual({
    insecureRemoteIframeEmbed: false,
    insecureIframeMessaging: false
  });
  expect(computeStorybookSecurity({protocol: 'https:', hostname: 'mac.tail1234.ts.net'})).toEqual({
    insecureRemoteIframeEmbed: true,
    insecureIframeMessaging: true
  });
});

test('CORS lets in loopback origins, and only the composed Storybook on the tailnet while one is served', () => {
  const tailnet = {protocol: 'https:', hostname: 'mac.tail1234.ts.net'} as const;
  const allows = (cors: ReturnType<typeof computeStorybookCors>, origin: string): boolean =>
    cors.origin.some(allowed => (typeof allowed === 'string' ? allowed === origin : allowed.test(origin)));
  const loopbackOnly = computeStorybookCors(undefined, 6008);
  const withTailnet = computeStorybookCors(tailnet, 6008);
  expect(allows(loopbackOnly, 'http://127.0.0.1:6008')).toBe(true);
  expect(allows(loopbackOnly, 'https://mac.tail1234.ts.net:6008')).toBe(false);
  expect(allows(withTailnet, 'http://localhost:6008')).toBe(true);
  expect(allows(withTailnet, 'https://mac.tail1234.ts.net:6008')).toBe(true);
  for (const origin of [
    'https://mac.tail1234.ts.net:5381',
    'http://mac.tail1234.ts.net:6008',
    'https://evil.mac.tail1234.ts.net:6008'
  ]) {
    expect(allows(withTailnet, origin), origin).toBe(false);
  }
});
