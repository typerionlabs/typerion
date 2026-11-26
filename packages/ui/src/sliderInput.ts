import {useEffect, useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import {EARLY_RANGE_TOUCH_ATTRIBUTE} from '#/earlyInput.ts';
import {SLIDER_THUMB_REM} from '#/theme/controlVars.ts';
import type {ControlAvailability} from '#/types/controls.ts';

/*
 * Types.
 */

export type SliderTouch = {x: number; y: number; intent: 'pending' | 'horizontal' | 'vertical'};

/*
 * Constants.
 */

/** Movement below this distance is still a tap rather than an intentional drag. */
const TOUCH_SLOP_PX = 8;

/*
 * Hooks.
 */

/**
 * Keeps a slider's value text written. The head script drops it when a reader moves the slider before
 * hydration, and React, which hydrated against the text it rendered, writes it again only once the
 * value changes, so a move adopted back where it started would leave a screen reader with no text.
 * @sideEffect Writes the slider's `aria-valuetext`.
 */
export function useValueText(ref: RefObject<HTMLInputElement | null>, text: string): void {
  useEffect(() => {
    const input = ref.current;
    if (input !== null && input.getAttribute('aria-valuetext') !== text) {
      input.setAttribute('aria-valuetext', text);
    }
  }, [ref, text]);
}

/**
 * Custom touches cannot fall back to native edits, even across a disabled interval.
 * @sideEffect Tracks touch ownership without canceling native page scrolling.
 */
export function useTouchOwnership(
  ref: RefObject<HTMLInputElement | null>,
  availability: ControlAvailability
): () => boolean {
  const isCanceled = useRef(false);
  const isTouchHeld = useRef(false);
  useLayoutEffect(() => {
    if (availability === 'disabled' && ref.current?.hasAttribute(EARLY_RANGE_TOUCH_ATTRIBUTE)) {
      isCanceled.current = true;
    }
  }, [availability, ref]);
  useEffect(() => {
    const input = ref.current;
    if (input === null) {
      throw new Error('A slider rendered without its range input.');
    }
    const release = {timer: undefined as number | undefined};
    const start = (): void => {
      clearTimeout(release.timer);
      isTouchHeld.current = true;
    };
    const end = (event: TouchEvent): void => {
      if (event.touches.length !== 0) {
        return;
      }
      // Native range events from this release still belong to the custom gesture.
      release.timer = window.setTimeout(() => {
        isTouchHeld.current = false;
      }, 0);
    };
    input.addEventListener('touchstart', start, {passive: true});
    window.addEventListener('touchend', end, {passive: true});
    window.addEventListener('touchcancel', end, {passive: true});
    return () => {
      clearTimeout(release.timer);
      input.removeEventListener('touchstart', start);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, [ref]);
  return () =>
    !isTouchHeld.current &&
    (!isCanceled.current || ref.current?.hasAttribute(EARLY_RANGE_TOUCH_ATTRIBUTE) !== true);
}

/*
 * Helpers.
 */

/** Locks a finger's first deliberate direction so scrolling never becomes a slider edit. */
export function readTouchIntent(start: SliderTouch, x: number, y: number): SliderTouch['intent'] {
  if (start.intent !== 'pending') {
    return start.intent;
  }
  const across = Math.abs(x - start.x);
  const down = Math.abs(y - start.y);
  if (Math.max(across, down) < TOUCH_SLOP_PX) {
    return 'pending';
  }
  return across > down ? 'horizontal' : 'vertical';
}

/** A thumb's width in CSS pixels, at the page's root font size. */
export function readThumbPx(): number {
  return SLIDER_THUMB_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}
