import type {ReactNode} from 'react';
import {userEvent, within} from 'storybook/test';

import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** What a story's `play` gets: the element the story draws in. */
export type PlayContext = {canvasElement: HTMLElement};

/*
 * Components.
 */

/** A story's controls side by side, wrapping on a narrow screen. */
export function Row({children}: {children: ReactNode}) {
  return (
    <div className={css({display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'control.inline'})}>
      {children}
    </div>
  );
}

/*
 * Helpers.
 */

/**
 * Moves focus to the story's first control from the keyboard, so it shows its focus ring.
 * @sideEffect Moves focus.
 */
export async function focusByKeyboard(): Promise<void> {
  await userEvent.tab();
}

/**
 * Opens what the story's first control opens, such as a menu or a popover, from the keyboard.
 * @sideEffect Moves focus and presses Enter.
 */
export async function openByKeyboard(): Promise<void> {
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
}

/**
 * Rests a mouse on the story's first element with `role`.
 * @sideEffect Moves the pointer.
 */
export async function hoverFirst({canvasElement}: PlayContext, role: string): Promise<void> {
  // A real mouse crosses the page on its way, so React Aria knows it's a mouse before it arrives, even
  // after a keyboard story. A hover that jumps straight onto a control shows no tooltip.
  await userEvent.hover(canvasElement);
  await userEvent.hover(findFirst(canvasElement, role));
}

/**
 * Holds a mouse press down on the story's first element with `role`, so it stays pressed.
 * @sideEffect Presses the pointer.
 */
export async function pressFirst({canvasElement}: PlayContext, role: string): Promise<void> {
  await userEvent.pointer({keys: '[MouseLeft>]', target: findFirst(canvasElement, role)});
}

/**
 * Presses the story's first element with `role`, such as a menu's button to open it.
 * @sideEffect Presses the pointer.
 */
export async function clickFirst({canvasElement}: PlayContext, role: string): Promise<void> {
  await userEvent.click(findFirst(canvasElement, role));
}

/**
 * Moves focus to the story's first control from the keyboard, and waits for the tooltip that shows.
 * @sideEffect Moves focus.
 */
export async function focusForTooltip(): Promise<void> {
  await focusByKeyboard();
  await waitForTooltip();
}

/**
 * Rests a mouse on the story's first element with `role`, and waits for the tooltip that shows.
 * @sideEffect Moves the pointer.
 */
export async function hoverForTooltip(context: PlayContext, role: string): Promise<void> {
  await hoverFirst(context, role);
  await waitForTooltip();
}

/** The tooltip loads lazily at the first hover or focus, so a check that follows must wait for it. */
export async function waitForTooltip(): Promise<void> {
  await within(document.body).findByRole('tooltip');
}

function findFirst(canvasElement: HTMLElement, role: string): HTMLElement {
  const [first] = within(canvasElement).getAllByRole(role);
  if (first === undefined) {
    throw new Error(`The story has no element with the role "${role}".`);
  }
  return first;
}
