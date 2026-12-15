import {expect, test} from 'vitest';

import {checkIsOtherOrigin, NEW_TAB_HINT_HTML} from '#/newTab.tsx';

/*
 * Constants.
 */

const PAGE_ORIGIN = 'https://app.example';

/*
 * Tests.
 */

test.each([
  'https://other.example/guide',
  'http://app.example/about',
  'https://app.example:8443/',
  'https://agents.app.example/connect',
  '//other.example/notes'
])('%s is on another origin', href => {
  expect(checkIsOtherOrigin(href, PAGE_ORIGIN)).toBe(true);
});

test.each([
  'https://app.example/about',
  'https://APP.example/about#licenses',
  '/about',
  'about',
  '#notes',
  '?tab=learn',
  'mailto:milo@example.com',
  'tel:+15550100'
])('%s stays on the page origin', href => {
  expect(checkIsOtherOrigin(href, PAGE_ORIGIN)).toBe(false);
});

test('without a known page origin, only an absolute web address is another', () => {
  expect(checkIsOtherOrigin('https://app.example/about', undefined)).toBe(true);
  expect(checkIsOtherOrigin('/about', undefined)).toBe(false);
  expect(checkIsOtherOrigin('mailto:milo@example.com', undefined)).toBe(false);
});

test('a page origin that is not an address fails loudly', () => {
  expect(() => checkIsOtherOrigin('/about', 'app.example')).toThrow("isn't an address");
});

test('the hint markup draws the arrow as SVG and speaks the hint', () => {
  const root = document.createElement('span');
  root.innerHTML = NEW_TAB_HINT_HTML;
  const svg = root.querySelector('svg')!;
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  expect(svg.querySelector('path')?.getAttribute('stroke-width')).toBe('2');
  expect(svg.querySelectorAll('path')).toHaveLength(2);
  expect(root.textContent).toBe('  (opens in a new tab)');
});
