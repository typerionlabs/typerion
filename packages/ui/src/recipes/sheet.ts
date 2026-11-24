import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';

/** A sheet over the whole window from one edge, and the content it scrolls. */
export const sheetRecipe = defineSlotRecipe({
  className: 'sheet',
  slots: ['overlay', 'sheet', 'content'],
  base: {
    overlay: {position: 'fixed', inset: '0', zIndex: 'sheet'},
    sheet: {width: 'sheet', height: 'pct100', backgroundColor: 'surface'},
    content: {
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      gap: 'sheet',
      height: 'pct100',
      padding: 'sheet',
      overflowY: 'auto',
      color: 'text',
      outline: 'none',
      ...OVERLAY_FOCUS_RING
    }
  }
});
