import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';

/*
 * Tests.
 */

test('a button takes keyboard focus and presses with Enter and Space', async () => {
  const onPress = vi.fn();
  const screen = await render(<Button onPress={onPress}>Save</Button>);
  const button = screen.getByRole('button', {name: 'Save'});

  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  // React Aria marks focus that came from the keyboard, which the focus ring is drawn on.
  await expect.element(button).toHaveAttribute('data-focus-visible');

  await userEvent.keyboard('{Enter}');
  await userEvent.keyboard(' ');
  expect(onPress).toHaveBeenCalledTimes(2);
});

test('a button has no axe violations', async () => {
  const screen = await render(<Button variant="primary">Save</Button>);

  const results = await axe.run(screen.container);

  expect(results.violations).toEqual([]);
});
