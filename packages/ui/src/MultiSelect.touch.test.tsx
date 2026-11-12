import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {MultiSelect} from '#/MultiSelect.tsx';
import type {MultiSelectOption} from '#/multiSelection.ts';

/*
 * Constants.
 */

/** Past the pills' count, so the options sit behind a button, two of them with the same label. */
const MOONS: readonly MultiSelectOption[] = [
  'Moon',
  'Phobos',
  'Deimos',
  'Io',
  'Europa',
  'Ganymede',
  'Callisto',
  'Titan',
  'Rhea',
  'Iapetus',
  'Dione',
  'Triton',
  'Triton'
].map((label, index) => ({value: `moon-${index}`, label}));

/*
 * Tests.
 */

test('on a touch screen the list opens without focusing the search, so no keyboard covers it', async () => {
  const screen = await render(
    <MultiSelect label="Moons" options={MOONS} selected="all" onChange={() => undefined} />
  );

  await userEvent.click(screen.getByRole('button', {name: 'Moons: All'}));

  await expect.element(screen.getByRole('dialog')).toBeVisible();
  await expect.element(screen.getByRole('searchbox')).not.toHaveFocus();
});
