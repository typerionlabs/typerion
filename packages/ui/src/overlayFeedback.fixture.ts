import {expect} from 'vitest';
import type {page} from 'vitest/browser';
import {userEvent} from 'vitest/browser';

import {
  computePointAlong,
  emulateTouchScreen,
  moveMouse,
  pressMouse,
  releaseMouse,
  tapFinger
} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const CENTER_ALONG = 0.5;
const VIEWPORT_INSET_PX = 1;
const HOVERING_DEVICE = '(hover: hover)';

/*
 * Helpers.
 */

/** @sideEffect Opens and closes the overlay with native pointer and keyboard input. */
export async function expectOverlayFeedback({
  trigger,
  overlay,
  property,
  pointer,
  treatment
}: {
  trigger: ReturnType<typeof page.getByRole>;
  overlay: ReturnType<typeof page.getByRole>;
  property: 'backgroundImage' | 'backgroundColor';
  pointer: 'mouse' | 'touch';
  treatment: 'pressed' | 'hover';
}): Promise<void> {
  await expect.element(trigger).toBeEnabled();
  const button = trigger.element();
  const readFeedback = (): string => getComputedStyle(button)[property];
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  let expected: string | undefined;
  // Hover paints only where the device hovers, so elsewhere there is no hover look to match.
  if (treatment === 'hover' && matchMedia(HOVERING_DEVICE).matches) {
    // An earlier test may have left the mouse on this spot, and a hover that doesn't move enters nothing.
    await moveMouse(away);
    await userEvent.hover(trigger);
    await expect.poll(() => button.hasAttribute('data-hovered')).toBe(true);
    await finishFeedback(button);
    expected = readFeedback();
  }
  if (pointer === 'touch') {
    await emulateTouchScreen();
  }
  await moveMouse(away);
  await expect.poll(() => button.hasAttribute('data-hovered')).toBe(false);
  await finishFeedback(button);
  const resting = readFeedback();
  const center = computePointAlong(button, CENTER_ALONG);
  if (pointer === 'touch') {
    await tapFinger(button);
  } else {
    await pressMouse(center);
    try {
      await expect.poll(() => button.hasAttribute('data-pressed')).toBe(true);
      if (treatment === 'pressed') {
        expected = readFeedback();
      }
    } finally {
      await releaseMouse(center);
    }
  }
  await expect.element(overlay).toBeVisible();
  if (pointer === 'mouse' && treatment === 'pressed') {
    expect(readFeedback()).toBe(expected);
  }
  await moveMouse(away);
  await expect.poll(() => button.hasAttribute('data-hovered')).toBe(false);
  await finishFeedback(button);
  expect(readFeedback()).not.toBe(resting);
  if (expected !== undefined) {
    expect(readFeedback()).toBe(expected);
  }
  await userEvent.keyboard('{Escape}');
  await expect.element(overlay).not.toBeInTheDocument();
  await finishFeedback(button);
  expect(readFeedback()).toBe(resting);
}

async function finishFeedback(button: Element): Promise<void> {
  await Promise.all(button.getAnimations().map(animation => animation.finished));
}
