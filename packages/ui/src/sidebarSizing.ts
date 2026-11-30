/*
 * Constants.
 */

export const SIDEBAR_DEFAULT_REM = 18;
export const SIDEBAR_MIN_REM = 14.5;
export const SIDEBAR_MAX_REM = 26.25;

/** CSS-pixel sizing keeps a saved width stable when the browser restores it before paint. */
export const SIDEBAR_WIDTH = {
  default: SIDEBAR_DEFAULT_REM * 16,
  min: SIDEBAR_MIN_REM * 16,
  max: SIDEBAR_MAX_REM * 16,
  step: 16
} as const;
