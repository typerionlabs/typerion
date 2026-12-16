import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ModifierKey} from '#/ModifierKey.tsx';

/*
 * Tests.
 */

test.each([
  {platform: 'mac', key: '⌘', other: 'Ctrl'},
  {platform: 'windows', key: 'Ctrl', other: '⌘'}
])(
  'a $platform modifier takes only the room of its own label and stays hidden with its container',
  async ({platform, key, other}) => {
    const root = document.documentElement;
    const previous = root.getAttribute('data-keyboard-platform');
    onTestFinished(() => {
      if (previous === null) {
        root.removeAttribute('data-keyboard-platform');
      } else {
        root.setAttribute('data-keyboard-platform', previous);
      }
    });
    root.removeAttribute('data-keyboard-platform');
    const screen = await render(<ModifierKey />);
    const modifier = screen.container.querySelector<HTMLElement>('[data-modifier-key]')!;
    root.setAttribute('data-keyboard-platform', platform);
    await expect.element(screen.getByText(key, {exact: true})).toBeVisible();
    await expect.element(screen.getByText(other, {exact: true})).not.toBeVisible();
    expect(modifier.getBoundingClientRect().width).toBe(
      screen.getByText(key, {exact: true}).element().getBoundingClientRect().width
    );
    expect((await axe.run(screen.container)).violations).toEqual([]);
    screen.container.style.visibility = 'hidden';
    await expect.element(screen.getByText(key, {exact: true})).not.toBeVisible();
    await expect.element(screen.getByText(other, {exact: true})).not.toBeVisible();
  }
);
