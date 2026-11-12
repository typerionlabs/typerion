import {expect, test} from 'vitest';

import {createScrollRestoration} from '#/lib/scrollRestoration.ts';

/*
 * Constants.
 */

const [SOURCE] = Object.values(
  import.meta.glob<string>('./scrollRestoration.ts', {query: '?raw', import: 'default', eager: true})
);

/*
 * Tests.
 */

test('the first render keeps the reader’s place, and every later navigation restores or resets as usual', () => {
  const scrollRestoration = createScrollRestoration();

  expect([scrollRestoration(), scrollRestoration(), scrollRestoration()]).toEqual([false, true, true]);
});

test('each router counts its own first render', () => {
  const first = createScrollRestoration();
  first();

  expect(createScrollRestoration()()).toBe(false);
});

test('the module imports nothing, so a router file that ships on every first load carries nothing else', () => {
  expect(SOURCE).toContain('export function createScrollRestoration');
  expect(SOURCE).not.toMatch(/^\s*(?:import|export\s.*\sfrom)\b/m);
});
