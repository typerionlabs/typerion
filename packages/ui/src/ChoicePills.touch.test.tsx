import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';

/*
 * Constants.
 */

const PLANETS: readonly PillOption[] = [
  {value: 'mercury', label: 'Mercury'},
  {value: 'venus', label: 'Venus'},
  {value: 'earth', label: 'Earth'}
];

/*
 * Tests.
 */

test('disabled pills need no callback, read as faded on a touch screen, and a tap picks nothing', async () => {
  const screen = await render(<ChoicePills label="Planet" options={PLANETS} value="venus" isDisabled />);

  for (const radio of screen.getByRole('radio').elements()) {
    expect(radio).toBeDisabled();
  }
  await userEvent.click(screen.getByText('Mercury'), {force: true});
  await expect.element(screen.getByRole('radio', {name: 'Venus'})).toBeChecked();
  expect(Number(getComputedStyle(screen.getByRole('group').element()).opacity)).toBeLessThan(1);
});
