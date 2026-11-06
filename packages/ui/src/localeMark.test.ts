import {expect, test} from 'vitest';

import {LOCALE_PENDING_ATTRIBUTE, LOCALE_PENDING_SCRIPT, markLocalePending} from '#/localeMark.ts';

/*
 * Tests.
 */

test("the page is marked only for a reader whose locale writes days, times or numbers unlike the server's", () => {
  const marks = ['en-US', 'en-GB', 'de-DE', 'not a locale'].map(readerLocale => {
    const root = document.createElement('html');
    markLocalePending('en-US', readerLocale, root, LOCALE_PENDING_ATTRIBUTE);
    return root.hasAttribute(LOCALE_PENDING_ATTRIBUTE);
  });

  expect(marks).toEqual([false, true, true, false]);
});

test('the head script is self-contained, so it marks the page as the helper would', () => {
  const expected = document.createElement('html');
  markLocalePending('en-US', navigator.language, expected, LOCALE_PENDING_ATTRIBUTE);
  document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE);

  // Run as a page's head runs it, with nothing of this module in scope.
  const script = document.createElement('script');
  script.textContent = LOCALE_PENDING_SCRIPT;
  document.head.append(script);
  script.remove();

  expect(document.documentElement.hasAttribute(LOCALE_PENDING_ATTRIBUTE)).toBe(
    expected.hasAttribute(LOCALE_PENDING_ATTRIBUTE)
  );
  document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
});
