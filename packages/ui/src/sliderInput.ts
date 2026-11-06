/*
 * What a slider's native inputs share, in the browser: the thumb's size for pointer math, and the value
 * text a screen reader hears.
 */

import {useEffect} from 'react';
import type {RefObject} from 'react';

import {SLIDER_THUMB_REM} from '#/theme/controlVars.ts';

/*
 * Helpers.
 */

/** A thumb's width in CSS pixels, at the page's root font size. */
export function readThumbPx(): number {
  return SLIDER_THUMB_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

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
