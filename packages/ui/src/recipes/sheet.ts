import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';

/*
 * Constants.
 */

/**
 * The window's visible height. A phone browser with its toolbar at the bottom can report `100dvh` short of
 * what it shows, so a sheet also stands as tall as the visual viewport React Aria measures on its overlay.
 * The variable resolves on the sheet, so it can't live in a token defined on the root.
 */
const VISIBLE_HEIGHT = 'max(token(sizes.fullHeight), var(--visual-viewport-height, token(sizes.fullHeight)))';

/*
 * Recipes.
 */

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
      // React Aria's overlay clips to the taller of the page and `100dvh`.
      minHeight: VISIBLE_HEIGHT,
      // A closing sheet keeps its slide without taking the page's next swipe.
      '&[data-exiting]': {pointerEvents: 'none'},
      // React Aria sizes the sheet's track to `100dvh` inline, and the track clips the sheet.
      '& [data-sheet-scroll]': {height: `${VISIBLE_HEIGHT} !important`}
    },
    // React Aria's stage stays `100dvh` and centers the sheet across it, so a taller sheet keeps its top.
    sheet: {alignSelf: 'flex-start', width: 'sheet', height: VISIBLE_HEIGHT, backgroundColor: 'surface'},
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
