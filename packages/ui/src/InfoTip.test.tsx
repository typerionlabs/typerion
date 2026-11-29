import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {InfoTip} from '#/InfoTip.tsx';
import {moveMouse} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const TIP = 'Notebooks others shared with you by link. Only their owner can change them.';
const POINTER_INSET_PX = 1;

/*
 * Tests.
 */

test('an inline ⓘ is described by its tip, opens it on a click, and shows its filled face while open', async () => {
  const screen = await render(<InfoTip size="sm" label="About shared with you" tip={TIP} />);
  await moveMouse({x: window.innerWidth - POINTER_INSET_PX, y: window.innerHeight - POINTER_INSET_PX});
  const button = screen.getByRole('button', {name: 'About shared with you'});
  await expect.element(button).toHaveAccessibleDescription(TIP);
  const [restFace, activeFace] = button.element().querySelectorAll('svg');
  await expect.poll(() => getComputedStyle(activeFace!).display).toBe('none');

  await userEvent.click(button);

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(TIP);
  expect(getComputedStyle(restFace!).display).toBe('none');
  expect(getComputedStyle(activeFace!).display).toBe('block');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
