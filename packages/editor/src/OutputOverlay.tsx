import {OutputFrame} from '#/OutputFrame.tsx';
import type {OutputProps} from '#/OutputFrame.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Names reader output accessibly, with a visible caption only when its state needs explaining. */
export function OutputOverlay(props: OutputProps & {readonly hasOutput?: boolean}) {
  return <OutputFrame {...props} caption="state" captionClassName={overlayLabel} />;
}

/*
 * Styles.
 */

const overlayLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'none',
  width: 'fill',
  transform: 'translateY(-100%)',
  lineHeight: 'control'
});
