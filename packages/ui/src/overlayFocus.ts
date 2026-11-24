import type {FocusEvent} from 'react';

/*
 * Helpers.
 */

/** @sideEffect Moves focus to the first available control, or the overlay when it has none. */
export function focusOverlayControl(root: HTMLElement): void {
  const controls = root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]');
  for (const control of controls) {
    if (
      control.tabIndex >= 0 &&
      !control.matches(':disabled') &&
      control.checkVisibility({visibilityProperty: true})
    ) {
      control.focus({preventScroll: true});
      return;
    }
  }
  root.focus({preventScroll: true});
}

/** @sideEffect Redirects an overlay's initial root focus without disturbing focus within it. */
export function handleOverlayFocus(event: FocusEvent<HTMLElement>): void {
  if (event.target === event.currentTarget) {
    focusOverlayControl(event.currentTarget);
  }
}
