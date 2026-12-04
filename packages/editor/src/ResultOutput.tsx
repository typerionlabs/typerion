import {isTextCell} from '@typerionlabs/format/languages';

import {OutputFrame} from '#/OutputFrame.tsx';
import type {OutputProps} from '#/OutputFrame.tsx';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Labels an editor result, reserving the text preview's existing caption space. */
export function ResultOutput(props: OutputProps) {
  return (
    <OutputFrame
      {...props}
      caption="result"
      className={cx(props.className, isTextCell(props) ? textPreview : undefined)}
      captionClassName={isTextCell(props) ? textPreviewLabel : undefined}
    />
  );
}

/*
 * Styles.
 */

const textPreview = css({
  '& > [data-text-prose]': {minHeight: 'calc(1em * {lineHeights.body})'},
  '& > [data-text-prose] > :first-child': {marginBlockStart: 'none'},
  '& > [data-text-prose] > :last-child': {marginBlockEnd: 'none'}
});

const textPreviewLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'output',
  maxWidth: 'calc(100% - 2 * {spacing.output})',
  lineHeight: 'control'
});
