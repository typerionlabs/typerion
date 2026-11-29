import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {MultiChoicePills} from '#/MultiChoicePills.tsx';

/*
 * Tests.
 */

test('disabled checkbox pills read as faded on touch and a tap changes nothing', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <MultiChoicePills
      label="Planets"
      options={[
        {value: 'mercury', label: 'Mercury'},
        {value: 'earth', label: 'Earth'}
      ]}
      value={['earth']}
      isDisabled
      onChange={onChange}
    />
  );
  await expect.element(screen.getByRole('checkbox', {name: 'Earth'})).toBeDisabled();
  await userEvent.click(screen.getByText('Mercury'), {force: true});
  await expect.element(screen.getByRole('checkbox', {name: 'Mercury'})).not.toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  expect(Number(getComputedStyle(screen.getByRole('group').element()).opacity)).toBeLessThan(1);
});
