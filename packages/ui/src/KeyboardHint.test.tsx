import {composeStories} from '@storybook/react-vite';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import * as stories from '#/KeyboardHint.stories.tsx';

const HINT = 'Escape, then Tab leaves the editor.';
const {Focused} = composeStories(stories);

test('keyboard focus shows guidance without changing layout, adding a tab stop or duplicating its description', async () => {
  const screen = await render(
    <>
      <Focused>
        <Button aria-describedby="instruction">Edit code</Button>
      </Focused>
      <Button>Next control</Button>
      <p id="instruction">{HINT}</p>
    </>
  );
  const editor = screen.getByRole('button', {name: 'Edit code'});
  const next = screen.getByRole('button', {name: 'Next control'});
  const before = next.element().getBoundingClientRect().toJSON();
  await userEvent.click(editor);
  const hint = screen.getByRole('tooltip', {includeHidden: true});
  await expect.element(hint).not.toBeInTheDocument();
  await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
  await expect.element(editor).toHaveFocus();
  await expect.element(hint).toBeVisible();
  expect(hint.element().textContent).toBe(HINT);
  const bounds = hint.element().getBoundingClientRect();
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
  await expect.element(editor).toHaveAccessibleDescription(HINT);
  expect(next.element().getBoundingClientRect().toJSON()).toEqual(before);
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(hint).not.toBeInTheDocument();
  await expect.element(editor).toHaveFocus();
  await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
  await expect.element(hint).toBeVisible();
  await userEvent.keyboard('{Tab}');
  await expect.element(next).toHaveFocus();
  await expect.element(hint).not.toBeInTheDocument();
});
