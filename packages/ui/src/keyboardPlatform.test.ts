import {expect, test} from 'vitest';

import {KEYBOARD_PLATFORM_SCRIPT, readKeyboardPlatform, readModifierKey} from '#/keyboardPlatform.ts';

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

test.each([
  {hint: '"macOS"', userAgent: 'Windows NT 10.0', expected: 'mac', key: '⌘'},
  {hint: '"iOS"', userAgent: '', expected: 'mac', key: '⌘'},
  {hint: '"Windows"', userAgent: 'Macintosh; Intel Mac OS X', expected: 'windows', key: 'Ctrl'},
  {hint: '"Linux"', userAgent: 'Macintosh; Intel Mac OS X', expected: 'linux', key: 'Ctrl'},
  {hint: '"Android"', userAgent: 'Macintosh', expected: 'linux', key: 'Ctrl'},
  {hint: undefined, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', expected: 'mac', key: '⌘'},
  {
    hint: undefined,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    expected: 'mac',
    key: '⌘'
  },
  {hint: undefined, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', expected: 'windows', key: 'Ctrl'},
  {hint: undefined, userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', expected: 'linux', key: 'Ctrl'},
  {hint: undefined, userAgent: '', expected: 'linux', key: 'Ctrl'}
])('request $hint / $userAgent uses $key', ({hint, userAgent, expected, key}) => {
  const headers = new Headers({'User-Agent': userAgent});
  if (hint !== undefined) {
    headers.set('Sec-CH-UA-Platform', hint);
  }
  const platform = readKeyboardPlatform({headers});
  expect(platform).toBe(expected);
  expect(readModifierKey(platform)).toBe(key);
  expect(readModifierKey(platform, 'spoken')).toBe(expected === 'mac' ? 'Command' : 'Control');
});

test('the static bootstrap respects a request platform and resolves a platform-neutral document', () => {
  const root = document.documentElement;
  const previous = root.getAttribute('data-keyboard-platform');
  try {
    root.setAttribute('data-keyboard-platform', 'windows');
    runPlatformScript();
    expect(root.getAttribute('data-keyboard-platform')).toBe('windows');
    root.removeAttribute('data-keyboard-platform');
    runPlatformScript();
    expect(root.getAttribute('data-keyboard-platform')).toBe(readKeyboardPlatform());
  } finally {
    if (previous === null) {
      root.removeAttribute('data-keyboard-platform');
    } else {
      root.setAttribute('data-keyboard-platform', previous);
    }
  }
});

/*
 * Helpers.
 */

/** @sideEffect Runs the same inline script as a document's head. */
function runPlatformScript(): void {
  const script = document.createElement('script');
  script.textContent = KEYBOARD_PLATFORM_SCRIPT;
  document.head.append(script);
  script.remove();
}
