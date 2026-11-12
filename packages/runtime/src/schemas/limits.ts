/*
 * Constants.
 */

/** The most a name or a short text in a message holds, past which the message is forged. */
export const MAX_TEXT_LENGTH = 1000;

/**
 * About twenty tall screens, so a notebook reporting millions
 * of pixels can't stretch the page past what a browser lays out.
 */
export const MAX_FRAME_HEIGHT = 20_000;

/** Bounds what a forged message can make the host draw. */
export const MAX_CONTROLS = 100;

export const MAX_CONTROL_LABEL_LENGTH = 1000;

export const KIBIBYTE = 1024;

export const MEBIBYTE = 1024 * KIBIBYTE;

/**
 * The most one of a notebook's files can be when the page reads it. A file the cells read can sit in the
 * page up to four times over, in the runtime's cache, Pyodide, webR and DuckDB, and a phone's tab has to
 * survive that. It's counted in decimal megabytes, as a file browser shows sizes. A host with a smaller
 * limit of its own keeps to that one, which sits below this.
 */
export const MAX_DATA_FILE_BYTES = 64_000_000;

/**
 * Each kind's cap, a guard against a runaway chart rather than a limit on style: past it, a figure would
 * take more than about 10 to 15 s to draw on a phone's CPU. Measured with Chromium's CPU slowed 4 times,
 * from a cell's end to its figure on screen, for a scatter of points:
 *
 * - Vega-Lite, about 36 bytes a point: 2.0 MiB in 5.2 s, 4.0 MiB in 10.7 s, 5.0 MiB in 17.4 s and
 *   8.1 MiB in 22.0 s.
 * - Plotly's WebGL, about 39 bytes a point: 394 KB in 1.0 s, 3.9 MB in 2.6 s.
 * - SVG, such as ggplot2's, about 235 bytes a point: 2.3 MB in 0.2 s, 16 MB in 6.1 s, 157 MB in 81 s.
 *
 * So 4 MiB holds about 100,000 Vega-Lite points, and 8 MiB about 35,000 ggplot2 points. A figure is
 * nearly all ASCII, so its length counts its bytes.
 */
export const FIGURE_CAPS = {
  'vega-lite': {length: 4 * MEBIBYTE, name: 'a Vega-Lite'},
  svg: {length: 8 * MEBIBYTE, name: 'an SVG'}
} as const;
