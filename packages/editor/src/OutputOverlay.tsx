import {isTextCell} from '@typerionlabs/format/languages';

import {OutputFrame} from '#/OutputFrame.tsx';
import type {OutputProps} from '#/OutputFrame.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * Names reader output accessibly, with a visible caption only when its state needs explaining. In a
 * card the caption sits on the line above the output, at the content's edge, where a slow run's sweep
 * also runs, so it takes no room. Prose has no card, so its caption hangs above the prose.
 */
export function OutputOverlay(props: OutputProps & {readonly hasOutput?: boolean}) {
  const label = isTextCell(props) ? proseLabel : cardLabel;
  return <OutputFrame {...props} caption="state" captionClassName={label} />;
}

/*
 * Styles.
 */

/** Centred on the line, its own background parting the line around its words. */
const cardLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'calc({spacing.output} - {spacing.output.label})',
  zIndex: 'lifted',
  maxWidth: 'calc(100% - 2 * ({spacing.output} - {spacing.output.label}))',
  paddingInline: 'output.label',
  transform: 'translateY(-50%)',
  backgroundColor: 'surface',
  lineHeight: 'control'
});

/** Above the prose, starting where its words do. */
const proseLabel = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'calc({spacing.output} + {borderWidths.control})',
  maxWidth: 'calc(100% - 2 * ({spacing.output} + {borderWidths.control}))',
  transform: 'translateY(-100%)',
  lineHeight: 'control'
});
