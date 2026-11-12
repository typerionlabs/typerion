import '#/index.css';
import {expect, test, vi} from 'vitest';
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
  const onChange = vi.fn();
  const screen = await render(
    <>
      <ChoicePills selectionMode="single" label="Planet" options={PLANETS} value="venus" isDisabled />
      <ChoicePills
        selectionMode="multiple"
        label="Planets"
        options={PLANETS}
        value={['earth']}
        isDisabled
        onChange={onChange}
      />
    </>
  );

  await expect.element(screen.getByRole('radio', {name: 'Venus'})).toBeDisabled();
  await userEvent.click(screen.getByText('Mercury').nth(1), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Mercury'})).not.toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  for (const group of screen.getByRole('group').elements()) {
    expect(Number(getComputedStyle(group).opacity)).toBeLessThan(1);
  }
});
