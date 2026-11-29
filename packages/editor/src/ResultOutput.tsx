import {OutputFrame} from '#/outputFrame.tsx';
import type {OutputProps} from '#/outputFrame.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Labels an editor result, reserving the text preview's existing caption space. */
export function ResultOutput(props: OutputProps) {
  return <OutputFrame {...props} captionClassName={props.language === 'md' ? textPreviewLabel : undefined} />;
}

/*
 * Styles.
 */

const textPreviewLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'output',
  maxWidth: 'calc(100% - 2 * {spacing.output})',
  lineHeight: 'control'
});
