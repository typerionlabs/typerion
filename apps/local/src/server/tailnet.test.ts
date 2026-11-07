import {expect, test} from 'vitest';

import {readTailnet} from '#/server/tailnet.ts';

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
