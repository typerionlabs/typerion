import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {NumberField} from '#/NumberField.tsx';

/*
 * Tests.
 */

test('a number field reports a typed number, and an emptied field as no number', async () => {
  const onChange = vi.fn();
  const screen = await render(<NumberField label="From" value={4} onChange={onChange} />);
  const input = screen.getByRole('textbox', {name: 'From'});

  await userEvent.fill(input, '');
  await userEvent.keyboard('{Tab}');
  expect(onChange).toHaveBeenLastCalledWith(undefined);
  await userEvent.fill(input, '2.5');
  await userEvent.keyboard('{Tab}');

  expect(onChange).toHaveBeenLastCalledWith(2.5);
});
