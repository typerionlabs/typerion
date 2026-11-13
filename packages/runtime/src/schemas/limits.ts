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
  plotly: {length: 4 * MEBIBYTE, name: 'a Plotly'},
  svg: {length: 8 * MEBIBYTE, name: 'an SVG'}
} as const;

/**
 * The most marks an SVG chart's hover details carry. Past it a chart is a cloud, read through its
 * data, and each mark's place and lines cost the page and a recording about 100 bytes.
 */
export const MAX_CHART_MARKS = 10_000;

/** The most lines one mark says, as a title's lines or a row's fields. */
export const MAX_MARK_LINES = 50;

/**
 * The most text a chart's marks say in all: about 200 characters for each of the most marks, so a
 * recording of them stays a fraction of its figure's own cap.
 */
export const MAX_MARKS_TEXT_LENGTH = 2 * MEBIBYTE;

/**
 * The most bands an SVG chart's picked axis maps, one a category. As many as a chart has marks, since
 * past it a band is under a pixel wide on any screen and no reader can pick one.
 */
export const MAX_PICK_BANDS = MAX_CHART_MARKS;
