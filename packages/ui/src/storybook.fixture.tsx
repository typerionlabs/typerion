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
 * Rests a mouse on the story's first element with `role`.
 * @sideEffect Moves the pointer.
 */
export async function hoverFirst({canvasElement}: PlayContext, role: string): Promise<void> {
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

function findFirst(canvasElement: HTMLElement, role: string): HTMLElement {
  const [first] = within(canvasElement).getAllByRole(role);
  if (first === undefined) {
    throw new Error(`The story has no element with the role "${role}".`);
  }
  return first;
}
