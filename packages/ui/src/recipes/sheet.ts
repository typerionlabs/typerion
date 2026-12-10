import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';

/** A sheet over the whole window from one edge, and the content it scrolls. */
export const sheetRecipe = defineSlotRecipe({
  className: 'sheet',
  slots: ['overlay', 'sheet', 'content'],
  defaultVariants: {layout: 'padded'},
  base: {
    // React Aria lays the overlay over the page as an absolute box at the scroll offset, sized in `dvh`.
    // Firefox on Android fits only fixed boxes to the space above its bottom toolbar, so there the sheet
    // stopped short of it. A fixed overlay that its track and stage fill ends where the window does in
    // every browser. Its `!important`s outrank React Aria's inline sizes.
    overlay: {
      position: 'fixed !important',
      inset: '0',
      height: 'auto !important',
      zIndex: 'sheet',
      // A closing sheet keeps its slide without taking the page's next swipe.
      '&[data-exiting]': {pointerEvents: 'none'},
      '& [data-sheet-scroll]': {top: '0 !important', height: 'pct100 !important'},
      // The stage is the track's one child with content. The others are empty snap markers.
      '& [data-sheet-scroll] > :has(> *)': {height: 'pct100 !important'}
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
