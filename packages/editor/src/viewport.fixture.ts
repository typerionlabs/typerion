import {onTestFinished} from 'vitest';
import {page} from 'vitest/browser';

/*
 * Constants.
 */

/** A desktop window's width, where a draft's bar shows Edit and Preview and every action. */
export const DESKTOP_WIDTH = 1000;

const VIEWPORT_HEIGHT = 900;

/*
 * Helpers.
 */

/** @sideEffect Resizes the viewport, and restores it when the test ends. */
export async function resizeViewport(width: number, height: number = VIEWPORT_HEIGHT): Promise<void> {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(width, height);
}
