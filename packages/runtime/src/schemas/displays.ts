/*
 * A cell's figure crosses from the runtime to the host and into a display frame. Its variable content
 * is one capped string, so refusing an oversized figure does not traverse its marks.
 */

import * as v from 'valibot';

import {tableDisplaySchema} from '#/schemas/tables.ts';

/*
 * Constants.
 */

export const KIBIBYTE = 1024;

export const MEBIBYTE = 1024 * KIBIBYTE;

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

/*
 * Schemas.
 */

const finiteNumberSchema = v.pipe(v.number(), v.finite());

const axisPairSchema = v.pipe(
  v.strictTuple([finiteNumberSchema, finiteNumberSchema]),
  v.check(pair => pair[0] !== pair[1], 'Axis limits must be distinct.'),
  v.readonly()
);

export const chartIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

export const chartLimitsSchema = v.strictObject({
  x: v.optional(axisPairSchema),
  y: v.optional(axisPairSchema)
});

const continuousAxisSchema = v.pipe(
  v.strictObject({
    kind: v.literal('continuous'),
    domain: axisPairSchema,
    range: axisPairSchema,
    scale: v.picklist(['linear', 'log'])
  }),
  v.check(
    axis => axis.scale !== 'log' || axis.domain.every(value => value > 0),
    'A logarithmic axis needs positive limits.'
  )
);

const svgZoomMapSchema = v.pipe(
  v.strictObject({
    box: v.strictObject({
      left: finiteNumberSchema,
      top: finiteNumberSchema,
      width: v.pipe(finiteNumberSchema, v.minValue(Number.MIN_VALUE)),
      height: v.pipe(finiteNumberSchema, v.minValue(Number.MIN_VALUE))
    }),
    x: v.optional(continuousAxisSchema),
    y: v.optional(continuousAxisSchema),
    isZoomed: v.boolean()
  }),
  v.check(map => map.x !== undefined || map.y !== undefined, 'A zoomable plot needs a continuous axis.')
);

const svgMarkupSchema = v.pipe(v.string(), v.maxLength(FIGURE_CAPS.svg.length));

const svgDisplaySchema = v.pipe(
  v.strictObject({
    kind: v.literal('svg'),
    markup: svgMarkupSchema,
    chartId: v.optional(chartIdSchema),
    zoom: v.optional(svgZoomMapSchema)
  }),
  v.check(
    figure => (figure.chartId === undefined) === (figure.zoom === undefined),
    'A zoomable figure names its retained chart.'
  )
);

export const chartRedrawSchema = v.strictObject({
  kind: v.literal('svg'),
  markup: svgMarkupSchema,
  chartId: chartIdSchema,
  zoom: svgZoomMapSchema
});

/** The spec as JSON text, so it holds plain data by construction and the frame parses it once. */
const vegaLiteDisplaySchema = v.strictObject({
  kind: v.literal('vega-lite'),
  specJson: v.pipe(v.string(), v.maxLength(FIGURE_CAPS['vega-lite'].length))
});

/** What a display frame draws. */
export const figureValueSchema = v.variant('kind', [svgDisplaySchema, vegaLiteDisplaySchema]);

/** What a cell shows: a figure, or a table, which the host shows as page content. */
export const displayValueSchema = v.variant('kind', [
  svgDisplaySchema,
  vegaLiteDisplaySchema,
  tableDisplaySchema
]);

/** Recorded figures retain their data, never a live retained-chart capability. */
export const recordedFigureValueSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('svg'), markup: svgMarkupSchema}),
  vegaLiteDisplaySchema
]);

/** A recorded image or first table page carries no live chart or table-query identity. */
export const recordedDisplayValueSchema = v.variant('kind', [
  ...recordedFigureValueSchema.options,
  v.omit(tableDisplaySchema, ['tableId'])
]);

/** Why a display frame drew nothing: its chart library didn't load, or it threw drawing the figure. */
export const displayFailureSchema = v.picklist(['load', 'draw']);

/*
 * Inferred types.
 */

export type ChartLimits = v.InferOutput<typeof chartLimitsSchema>;

export type ChartRedraw = v.InferOutput<typeof chartRedrawSchema>;

/** A figure a display frame draws: an SVG document, or a Vega-Lite spec. */
export type FigureValue = v.InferOutput<typeof figureValueSchema>;

/** A cell's figure, or its table's columns and first page. */
export type DisplayValue = v.InferOutput<typeof displayValueSchema>;

export type RecordedDisplayValue = v.InferOutput<typeof recordedDisplayValueSchema>;

export type RecordedFigureValue = v.InferOutput<typeof recordedFigureValueSchema>;

/**
 * A library that failed to load stays failed in the frame's document, so only a fresh frame loads it
 * again. A draw that failed fails the same way until the figure changes.
 */
export type DisplayFailure = v.InferOutput<typeof displayFailureSchema>;

/*
 * Helpers.
 */

/** Preserves display data without granting retained runtime operations. */
export function computeRecordedDisplay(display: DisplayValue): RecordedDisplayValue {
  if (display.kind === 'svg') {
    return {kind: display.kind, markup: display.markup};
  }
  if (display.kind === 'table') {
    return {
      kind: display.kind,
      columns: display.columns,
      rows: display.rows,
      rowCount: display.rowCount,
      selection: display.selection,
      pageRowIds: display.pageRowIds
    };
  }
  return display;
}
