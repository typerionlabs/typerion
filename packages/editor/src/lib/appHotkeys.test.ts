import {afterEach, expect, test} from 'vitest';

import {checkIsPageCovered} from '#/lib/appHotkeys.ts';

/*
 * Tests.
 */

afterEach(() => {
  document.body.replaceChildren();
});

test('a modal still sliding in covers the page before React Aria hides it', () => {
  document.body.innerHTML = `
    <main>Notebook</main>
    <div data-entering="true"><section role="dialog" aria-label="Your notebooks"></section></div>
  `;

  expect(checkIsPageCovered()).toBe(true);
});

test('a popover entering beside the page leaves it uncovered', () => {
  document.body.innerHTML = `
    <main>Notebook</main>
    <div data-entering="true" data-placement="bottom"><section role="dialog" aria-label="Exports"></section></div>
  `;

  expect(checkIsPageCovered()).toBe(false);
});
