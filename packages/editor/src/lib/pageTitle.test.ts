import {expect, test} from 'vitest';

import {computePageTitle} from '#/lib/pageTitle.ts';

/*
 * Constants.
 */

const [SOURCE] = Object.values(
  import.meta.glob<string>('./pageTitle.ts', {query: '?raw', import: 'default', eager: true})
);

/*
 * Tests.
 */

test("a page's tab names the page, then the site, and the site's own page names only the site", () => {
  expect(computePageTitle('Tide tables')).toBe('Tide tables · Typerion');
  expect(computePageTitle('  ')).toBe('Untitled · Typerion');
  expect(computePageTitle('Typerion')).toBe('Typerion');
});

test("a title that turns its text around keeps the turn to itself, so the site's name still follows it", () => {
  expect(computePageTitle('‮forecast')).toBe('⁨‮forecast⁩ · Typerion');
  expect(computePageTitle('جداول المد')).toBe('جداول المد · Typerion');
});

test("the module imports nothing, so a route's head that ships on every first load carries nothing else", () => {
  expect(SOURCE).toContain('export function computePageTitle');
  expect(SOURCE).not.toMatch(/^\s*(?:import|export\s.*\sfrom)\b/m);
});
