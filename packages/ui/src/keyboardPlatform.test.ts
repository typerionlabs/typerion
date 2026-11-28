import {expect, test} from 'vitest';

import {readKeyboardPlatform} from '#/keyboardPlatform.ts';

/*
 * Tests.
 */

test.each([
  {
    platform: 'MacIntel',
    userAgent: 'Macintosh',
    vendor: 'Apple Computer, Inc.',
    maxTouchPoints: 0,
    expected: 'mac'
  },
  {platform: 'Win32', userAgent: 'Windows NT 10.0', vendor: '', maxTouchPoints: 0, expected: 'windows'},
  {
    platform: 'Linux x86_64',
    userAgent: 'X11; Linux x86_64',
    vendor: '',
    maxTouchPoints: 0,
    expected: 'linux'
  },
  {
    platform: 'Linux x86_64',
    userAgent: 'Macintosh; Intel Mac OS X 10_15_7',
    vendor: 'Apple Computer, Inc.',
    maxTouchPoints: 0,
    expected: 'linux'
  },
  {
    platform: 'iPhone',
    userAgent: 'Mobile/15E148',
    vendor: 'Apple Computer, Inc.',
    maxTouchPoints: 1,
    expected: 'mac'
  },
  {
    platform: 'iPad',
    userAgent: 'Version/18.0',
    vendor: 'Apple Computer, Inc.',
    maxTouchPoints: 5,
    expected: 'mac'
  },
  {
    platform: 'Linux x86_64',
    userAgent: 'Mobile/15E148',
    vendor: 'Google Inc.',
    maxTouchPoints: 5,
    expected: 'linux'
  }
])('resolves $platform, $userAgent, $vendor and $maxTouchPoints to $expected', ({expected, ...browser}) => {
  expect(readKeyboardPlatform(browser)).toBe(expected);
});
