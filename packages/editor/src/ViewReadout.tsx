import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';

import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * How long the words must hold still before a screen reader hears them. Longer than a second, so a
 * clock that ticks once a second never settles and is never spoken, while a slider's resting value and
 * a state the picture arrives at are spoken once each.
 */
const ANNOUNCE_SETTLE_MS = 1500;

/**
 * How long the words must hold still before the readout lets go of the tallest height they reached, so
 * a value dragged through a longer line never moves the page under it while it's moving.
 */
const HEIGHT_SETTLE_MS = 1000;

/*
 * Components.
 */

/**
 * What a view says right now, as text under it. The eye gets every change as it happens. A screen
 * reader gets only the words they settle on, because a live region fed many times a second speaks
 * fragments, and one fed once a second drowns out the rest of the page.
 */
export function ViewReadout({cellName, text}: {cellName: string; text: string}) {
  const announced = useSettledValue(text, ANNOUNCE_SETTLE_MS);
  const {ref, style} = useHeldHeight(text);
  return (
    <>
      <output
        ref={ref}
        className={readout}
        style={style}
        aria-live="off"
        aria-label={`Readout of cell ${cellName}`}
        {...HELD_OUTPUT}
      >
        {text}
      </output>
      <span className={srOnly} role="status">
        {announced}
      </span>
    </>
  );
}

/*
 * Styles.
 */

/**
 * Centred while it fits on one line, and set from the left once it wraps, as the caption is. No wider
 * than the prose, so a wrapped line lines up with it.
 */
const readout = css({
  ...heldOutputStyles,
  display: 'block',
  width: 'contentFit',
  maxWidth: 'min({sizes.fill}, {sizes.readableColumn})',
  marginInline: 'auto',
  paddingInline: 'output',
  minHeight: 'var(--held-height, {sizes.readout.line})',
  lineHeight: 'body',
  color: 'text',
  whiteSpace: 'pre-line',
  fontVariantNumeric: 'tabular-nums'
});

const srOnly = css({srOnly: true});

/*
 * Helpers.
 */

/** The latest value that has gone unchanged for `delayMs`. Empty until the first value settles. */
function useSettledValue(value: string, delayMs: number): string {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

/**
 * The tallest height the words have reached while they keep changing, held as a minimum and let go once
 * they hold still.
 * @sideEffect Measures the element after each change.
 */
function useHeldHeight(text: string) {
  const ref = useRef<HTMLOutputElement>(null);
  const [held, setHeld] = useState<number | undefined>(undefined);
  useEffect(() => {
    const element = ref.current;
    if (element === null) {
      throw new Error('A readout rendered without its element.');
    }
    const height = element.getBoundingClientRect().height;
    setHeld(previous => (previous === undefined || height > previous ? height : previous));
    const timer = window.setTimeout(() => setHeld(undefined), HEIGHT_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const style = {'--held-height': held === undefined ? undefined : `${held}px`} as CSSProperties;
  return {ref, style};
}
