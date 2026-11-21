import {useEffect, useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import {EARLY_RANGE_TOUCH_ATTRIBUTE} from '#/earlyInput.ts';
import {SLIDER_THUMB_REM} from '#/theme/controlVars.ts';
import type {ControlAvailability} from '#/types/controls.ts';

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
 * A disabled interval retires a still-held pre-hydration touch until its real release.
 * @sideEffect Registers exclusive touch ownership on `ref`.
 */
export function useTouchOwnership(
  ref: RefObject<HTMLInputElement | null>,
  availability: ControlAvailability
): () => boolean {
  const isCanceled = useRef(false);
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
    const ownTouch = (event: TouchEvent): void => {
      if (!input.matches(':disabled')) {
        event.preventDefault();
      }
    };
    input.addEventListener('touchstart', ownTouch, {passive: false});
    return () => {
      input.removeEventListener('touchstart', ownTouch);
    };
  }, [ref]);
  return () => !isCanceled.current || ref.current?.hasAttribute(EARLY_RANGE_TOUCH_ATTRIBUTE) !== true;
}

/*
 * Helpers.
 */

/** A thumb's width in CSS pixels, at the page's root font size. */
export function readThumbPx(): number {
  return SLIDER_THUMB_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}
