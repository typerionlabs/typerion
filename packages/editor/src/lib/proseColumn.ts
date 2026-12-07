import {css} from '#styled-system/css/index.js';

/*
 * Styles.
 */

/**
 * The band a reader's prose sits in: as wide as a code card, with its content past the card's border, so
 * prose and a card that share it start their content together.
 */
export const proseFrameStyles = css.raw({
  width: 'fill',
  maxWidth: 'splitColumn',
  marginInline: 'auto',
  paddingInline: 'calc({spacing.output} + {borderWidths.control})',
  _moreContrast: {
    paddingInline: 'calc({spacing.output} + {borderWidths.control.more})'
  }
});

/** The prose measure, centred in its frame. */
export const proseMeasureStyles = css.raw({
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto'
});
