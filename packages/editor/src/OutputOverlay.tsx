import {OutputFrame} from '#/OutputFrame.tsx';
import type {OutputProps} from '#/OutputFrame.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Labels visible reader output without adding a row or speaking about an empty result. */
export function OutputOverlay(props: OutputProps & {readonly hasOutput?: boolean}) {
  return <OutputFrame {...props} captionClassName={overlayLabel} />;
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
