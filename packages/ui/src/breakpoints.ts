/*
 * The design system's width breakpoints as plain data, for a media query built in code, which can't
 * read a CSS variable. The tokens are built from it, so a query and the page's layout can't drift apart.
 */

/*
 * Constants.
 */

export const NARROW = '30rem';

/** The narrowest page whose cells split their output beside their code: their column and its padding. */
const SPLIT_PAGE_REM = 60;

/** A side panel's width beside the page. */
export const SIDE_PANEL_REM = 24;

/** A fixed sidebar allowance keeps panel breakpoints stable during resizing. */
export const SIDEBAR_REM = 18.75;

/** The narrowest column worth leaving visible beside a covering panel, about 40 characters. */
const READABLE_COLUMN_REM = 16;

/**
 * Width breakpoints, for layout and typography only. Tap targets follow the pointer, never the width.
 * They read the window, not a container around the page, since WebKit misplaces a frame inside a
 * container query, as a cell's frame in the page is, and sends its events and scrolls to the wrong place.
 */
export const breakpoints = {
  narrow: NARROW,
  /** Below this a covering panel leaves less than a readable column, so it becomes a sheet. */
  panelSheet: `${SIDE_PANEL_REM + READABLE_COLUMN_REM}rem`,
  /** Below this the panel covers the page, keeping the column it hands back from splitting cells again. */
  panelCover: `${SPLIT_PAGE_REM + SIDE_PANEL_REM}rem`,
  /** As `panelCover`, while the docked sidebar takes its width from the page too. */
  panelCoverBesideSidebar: `${SPLIT_PAGE_REM + SIDE_PANEL_REM + SIDEBAR_REM}rem`,
  /** From this the notebooks sidebar is a column beside the page, and below it a drawer over it. */
  sidebar: `${SPLIT_PAGE_REM}rem`
} as const;
