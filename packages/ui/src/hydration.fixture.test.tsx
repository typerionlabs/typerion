import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {takeEarlyInput} from '#/earlyInput.ts';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';

/*
 * Constants.
 */

const SPEED_ID = 'speed';

/*
 * Tests.
 */

test('a slider moved before hydration drops its value text under the head script', async () => {
  const server = renderOnServer(
    <input id={SPEED_ID} type="range" aria-label="Speed" aria-valuetext="40 m/s" />
  );
  const input = queryServerElement<HTMLInputElement>(server.container, 'input');

  await userEvent.fill(page.elementLocator(input), '80');

  expect(input.hasAttribute('aria-valuetext')).toBe(false);
});

test("a later page's taken-over slider keeps its value text, unheard by an earlier page's script", async () => {
  const server = renderOnServer(
    <input id={SPEED_ID} type="range" aria-label="Speed" aria-valuetext="40 m/s" />
  );
  const input = queryServerElement<HTMLInputElement>(server.container, 'input');
  await server.hydrate();
  takeEarlyInput(SPEED_ID);

  await userEvent.fill(page.elementLocator(input), '60');

  expect(input.getAttribute('aria-valuetext')).toBe('40 m/s');
});
