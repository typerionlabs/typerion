import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';

/** A sheet over the whole window from one edge, and the content it scrolls. */
export const sheetRecipe = defineSlotRecipe({
  className: 'sheet',
  slots: ['overlay', 'sheet', 'content'],
  defaultVariants: {layout: 'padded'},
  base: {
    overlay: {
      position: 'fixed',
      inset: '0',
      zIndex: 'sheet',
      // A closing sheet keeps its slide without taking the page's next swipe.
      '&[data-exiting]': {pointerEvents: 'none'}
    },
    sheet: {width: 'sheet', height: 'pct100', backgroundColor: 'surface'},
    content: {
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      gap: 'sheet',
      height: 'pct100',
      padding: 'sheet',
      overflowY: 'auto',
      scrollbarGutter: 'stable',
      color: 'text',
      outline: 'none',
      ...OVERLAY_FOCUS_RING
    }
  },
  variants: {
    layout: {
      padded: {},
      edge: {content: {padding: '0', gap: '0', overflow: 'hidden', scrollbarGutter: 'auto'}}
    }
  }
});
