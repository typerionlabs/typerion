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

/** The notebooks sidebar's width beside the page. */
export const SIDEBAR_REM = 18.75;

/**
 * The narrowest page column left beside a docked side panel: a 320 px phone's width, the narrowest the
 * page is laid out for. Below it the panel is a sheet instead.
 */
const PAGE_COLUMN_MIN_REM = 20;

/**
 * Width breakpoints, for layout and typography only. Tap targets follow the pointer, never the width.
 * They read the window, not a container around the page, since WebKit misplaces a frame inside a
 * container query, as a cell's frame in the page is, and sends its events and scrolls to the wrong place.
 */
export const breakpoints = {
  narrow: NARROW,
  /** Below this a side panel beside the page would leave too little of it, so it's a sheet instead. */
  panelSheet: `${SIDE_PANEL_REM + PAGE_COLUMN_MIN_REM}rem`,
  /** As `panelSheet`, while the notebooks sidebar is a column beside the page and takes its width too. */
  panelSheetBesideSidebar: `${SIDEBAR_REM + SIDE_PANEL_REM + PAGE_COLUMN_MIN_REM}rem`,
  /** From this the notebooks sidebar is a column beside the page, and below it a drawer over it. */
  sidebar: `${SPLIT_PAGE_REM}rem`
} as const;
