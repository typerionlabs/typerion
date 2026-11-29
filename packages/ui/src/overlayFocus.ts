import type {FocusEvent} from 'react';

/*
 * Constants.
 */

/** Initial focus identifies the dialog, rather than asking for a control's tooltip. */
export const INITIAL_OVERLAY_FOCUS = 'data-overlay-initial-focus';

const CONTROL_SELECTOR = 'button, a[href], input, select, textarea, [role="button"], [role="link"]';

/*
 * Helpers.
 */

/** @sideEffect Moves a dialog's initial focus onto its first available control without scrolling. */
export function focusOverlayControl(container: HTMLElement): void {
  const control = Array.from(container.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).find(
    element =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled, [aria-disabled="true"]') &&
      element.closest('[inert], [aria-hidden="true"]') === null &&
      element.checkVisibility()
  );
  if (control === undefined) {
    container.focus({preventScroll: true});
    return;
  }
  control.setAttribute(INITIAL_OVERLAY_FOCUS, '');
  control.addEventListener('blur', () => control.removeAttribute(INITIAL_OVERLAY_FOCUS), {once: true});
  control.focus({preventScroll: true});
}

/** @sideEffect Redirects only container focus, preserving explicit autofocus such as Cancel. */
export function handleOverlayFocus(event: FocusEvent<HTMLElement>): void {
  if (event.target === event.currentTarget) {
    focusOverlayControl(event.currentTarget);
  }
}
