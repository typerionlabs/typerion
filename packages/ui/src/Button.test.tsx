import '#/index.css';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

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

test('in forced colors, a button rings only once focus reaches it from the keyboard', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(<Button>Save</Button>);
  const button = screen.getByRole('button', {name: 'Save'}).element();
  expect(getComputedStyle(button).outlineStyle).toBe('none');

  await userEvent.keyboard('{Tab}');

  expect(getComputedStyle(button).outlineStyle).toBe('solid');
});
