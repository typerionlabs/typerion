import {GridList, GridListItem} from 'react-aria-components';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {announce, clearAnnouncements} from '#/feedback.ts';

/*
 * Constants.
 */

/** React Aria's announcer keeps its live regions as logs, apart from any other live region on a page. */
const POLITE_REGION = '[role="log"][aria-live="polite"]';
const ASSERTIVE_REGION = '[role="log"][aria-live="assertive"]';
const MESSAGE = 'Milo’s agent changed cell chart.';
const CANCELLED_MESSAGE = 'The earlier result is ready.';
/** React Aria waits a moment before writing its region, so a screen reader notices the change. */
const SPOKEN_WITHIN_MS = 3000;

/*
 * Tests.
 */

test('an announcement speaks politely through the same announcer React Aria’s components use, and shows nothing', async () => {
  const screen = await render(
    <GridList aria-label="Notebooks" selectionMode="single">
      <GridListItem id="orbits">Orbits</GridListItem>
      <GridListItem id="tides">Tides</GridListItem>
    </GridList>
  );
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('row', {name: 'Orbits'})).toHaveFocus();
  await userEvent.keyboard(' ');
  // A selection is the component's own announcement, which React Aria speaks assertively.
  await expect
    .poll(() => readRegion(ASSERTIVE_REGION), {timeout: SPOKEN_WITHIN_MS})
    .toContain('Orbits selected.');
  announce(CANCELLED_MESSAGE);
  clearAnnouncements();
  announce(MESSAGE);
  await expect.poll(() => readRegion(POLITE_REGION), {timeout: SPOKEN_WITHIN_MS}).toContain(MESSAGE);
  expect(readRegion(POLITE_REGION)).not.toContain(CANCELLED_MESSAGE);
  expect(readRegion(ASSERTIVE_REGION)).not.toContain(MESSAGE);
  expect(document.querySelectorAll(POLITE_REGION)).toHaveLength(1);
  expect(document.querySelectorAll(ASSERTIVE_REGION)).toHaveLength(1);
  const polite = document.querySelector(POLITE_REGION);
  if (!(polite instanceof HTMLElement)) {
    throw new Error('The polite live region is missing.');
  }
  expect(polite.parentElement).toBe(document.querySelector(ASSERTIVE_REGION)?.parentElement);
  expect(polite.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  clearAnnouncements();
  expect(readRegion(POLITE_REGION)).toBe('');
  expect(readRegion(ASSERTIVE_REGION)).toContain('Orbits selected.');
});

/*
 * Helpers.
 */

function readRegion(selector: string): string {
  return document.querySelector(selector)?.textContent ?? '';
}
