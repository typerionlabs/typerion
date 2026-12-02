import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';

import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * How long the words must hold still before the readout lets go of the tallest height they reached, so
 * a value dragged through a longer line never moves the page under it while it's moving.
 */
const HEIGHT_SETTLE_MS = 1000;

/*
 * Components.
 */

/** A view's current text. Run announcements own its speech, including settled input changes. */
export function ViewReadout({cellName, text}: {cellName: string; text: string}) {
  const {ref, style} = useHeldHeight(text);
  return (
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

/*
 * Hooks.
 */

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
