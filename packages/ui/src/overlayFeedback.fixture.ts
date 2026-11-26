import {expect} from 'vitest';
import type {page} from 'vitest/browser';
import {userEvent} from 'vitest/browser';

import {computePointAlong, moveMouse, pressMouse, releaseMouse, tapFinger} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const CENTER_ALONG = 0.5;
const VIEWPORT_INSET_PX = 1;

/*
 * Helpers.
 */

/** @sideEffect Opens and closes the overlay with native pointer and keyboard input. */
export async function expectOverlayFeedback({
  trigger,
  overlay,
  pointer,
  treatment
}: {
  trigger: ReturnType<typeof page.getByRole>;
  overlay: ReturnType<typeof page.getByRole>;
  pointer: 'mouse' | 'touch';
  treatment: 'pressed' | 'hover';
}): Promise<void> {
  await expect.element(trigger).toBeEnabled();
  const button = trigger.element();
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  let expected: string | undefined;
  // A touch screen paints no hover, so only a mouse has a hover look to match.
  if (treatment === 'hover' && pointer === 'mouse') {
    // An earlier test may have left the mouse on this spot, and a hover that doesn't move enters nothing.
    await moveMouse(away);
    await userEvent.hover(trigger);
    await expect.poll(() => button.hasAttribute('data-hovered')).toBe(true);
    await finishFeedback(button);
    expected = readControlFeedback(button);
  }
  await moveMouse(away);
  await expect.poll(() => button.hasAttribute('data-hovered')).toBe(false);
  await finishFeedback(button);
  const resting = readControlFeedback(button);
  const center = computePointAlong(button, CENTER_ALONG);
  if (pointer === 'touch') {
    await tapFinger(button);
  } else {
    await pressMouse(center);
    try {
      await expect.poll(() => button.hasAttribute('data-pressed')).toBe(true);
      if (treatment === 'pressed') {
        expect(readControlFeedback(button)).not.toBe(resting);
      }
    } finally {
      await releaseMouse(center);
    }
  }
  await expect.element(overlay).toBeVisible();
  await moveMouse(away);
  await expect.poll(() => button.hasAttribute('data-hovered')).toBe(false);
  await finishFeedback(button);
  expect(readControlFeedback(button)).not.toBe(resting);
  if (expected !== undefined) {
    expect(readControlFeedback(button)).toBe(expected);
  }
  await userEvent.keyboard('{Escape}');
  await expect.element(overlay).not.toBeInTheDocument();
  await finishFeedback(button);
  expect(readControlFeedback(button)).toBe(resting);
}

/** @sideEffect Reads the control's fill and, when requested, its forced-color contour. */
export function readControlFeedback(button: Element, detail: 'fill' | 'fill-and-outline' = 'fill'): string {
  const style = getComputedStyle(button);
  return JSON.stringify([
    style.backgroundImage,
    style.backgroundColor,
    ...(detail === 'fill-and-outline' ? [style.outlineStyle, style.outlineWidth, style.outlineOffset] : [])
  ]);
}

async function finishFeedback(button: Element): Promise<void> {
  await Promise.all(button.getAnimations().map(animation => animation.finished));
}
