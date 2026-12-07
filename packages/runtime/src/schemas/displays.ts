/*
 * A cell's figure crosses from the runtime to the host and into a display frame. Its drawing is one
 * capped string, so refusing an oversized figure does not traverse its shapes. The marks an SVG chart
 * carries for its hover are counted and their text totalled before any is read.
 */

import * as v from 'valibot';

import {checkPickMetadataBudget} from '#/lib/chartPickAdmission.ts';
import {
  chartBinsSchema,
  chartCategoriesSchema,
  chartColorsSchema,
  displayPickSchema,
  semanticChartPickSchema
} from '#/schemas/chartPicks.ts';
import {
  FIGURE_CAPS,
  MAX_CHART_MARKS,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_PICK_BANDS,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';
import {recordedHashSchema, recordedNativeDrawingSchema} from '#/schemas/recordedAssets.ts';
import {chartDataSchema, recordedChartDataSchema, tableDisplaySchema} from '#/schemas/tables.ts';

/*
 * Constants.
 */

/** Below every table a run counts, which start at zero. */
export const RECORDED_TABLE_ID = -1;

/** Bounds a record's picture to a few captures, one for each width a reader's box commonly takes. */
const MAX_PICTURE_WIDTHS = 8;

/*
 * Schemas.
 */

const finiteNumberSchema = v.pipe(v.number(), v.finite());

const axisPairSchema = v.pipe(
  v.strictTuple([finiteNumberSchema, finiteNumberSchema]),
  v.check(pair => pair[0] !== pair[1], 'Axis limits must be distinct.'),
  v.readonly()
);

const plotBoxSchema = v.strictObject({
  left: finiteNumberSchema,
  top: finiteNumberSchema,
  width: v.pipe(finiteNumberSchema, v.minValue(Number.MIN_VALUE)),
  height: v.pipe(finiteNumberSchema, v.minValue(Number.MIN_VALUE))
});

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
    box: plotBoxSchema,
    x: v.optional(continuousAxisSchema),
    y: v.optional(continuousAxisSchema),
    isZoomed: v.boolean()
  }),
  v.check(map => map.x !== undefined || map.y !== undefined, 'A zoomable plot needs a continuous axis.')
);

const svgMarkupSchema = v.pipe(v.string(), v.maxLength(FIGURE_CAPS.svg.length));

const chartMarkSchema = v.strictObject({
  x: finiteNumberSchema,
  y: finiteNumberSchema,
  lines: v.pipe(
    v.array(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))),
    v.maxLength(MAX_MARK_LINES),
    v.readonly()
  ),
  /** The mark's left, top, right and bottom edges, for a mark that covers an area. */
  box: v.optional(
    v.pipe(
      v.strictTuple([finiteNumberSchema, finiteNumberSchema, finiteNumberSchema, finiteNumberSchema]),
      v.readonly()
    )
  )
});

/**
 * An SVG chart's marks, in the SVG's own units, and what each says on hover. Counted, and their text
 * totalled, before any mark is checked, so a forged list costs one pass.
 */
const chartMarksSchema = v.pipe(
  v.custom<readonly unknown[]>(
    checkIsWithinMarkCaps,
    'A chart holds at most its cap of marks and their text.'
  ),
  v.array(chartMarkSchema),
  v.readonly()
);

/** A picked axis of an SVG chart in the SVG's own units: a continuous scale, or a band per category. */
const svgAxisMapSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('continuous'),
    domain: axisPairSchema,
    range: axisPairSchema,
    scale: v.picklist(['linear', 'log']),
    bins: v.optional(chartBinsSchema)
  }),
  v.strictObject({
    kind: v.literal('bands'),
    bands: v.pipe(
      v.array(
        v.strictObject({
          category: v.union([v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)), finiteNumberSchema]),
          start: finiteNumberSchema,
          end: finiteNumberSchema
        })
      ),
      v.maxLength(MAX_PICK_BANDS),
      v.readonly()
    )
  })
]);

/**
 * Where an SVG chart's plot lies in the SVG's own units, and how each axis a reader picks along maps to
 * them, as the code that drew it read its scales. The frame has no scales of its own for an SVG.
 */
const svgPickMapSchema = v.pipe(
  v.custom<unknown>(
    value => checkPickMetadataBudget(value, 'svgMap'),
    'An SVG pick map stays within the shared chart-metadata budget.'
  ),
  v.strictObject({
    box: plotBoxSchema,
    x: v.optional(svgAxisMapSchema),
    y: v.optional(svgAxisMapSchema),
    panels: v.optional(v.pipe(v.array(plotBoxSchema), v.maxLength(MAX_PICK_BANDS), v.readonly())),
    legend: v.optional(
      v.pipe(
        v.strictObject({
          categories: chartCategoriesSchema,
          colors: chartColorsSchema,
          extent: v.picklist(['box', 'across'])
        }),
        v.check(
          legend => legend.colors.length === 0 || legend.colors.length === legend.categories.length,
          'A drawn legend has one color per category, or text only.'
        )
      )
    )
  })
);

const svgMarkEntries = {
  marks: v.optional(chartMarksSchema),
  marksError: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
};

const svgDisplaySchema = v.pipe(
  v.strictObject({
    kind: v.literal('svg'),
    markup: svgMarkupSchema,
    chartId: v.optional(chartIdSchema),
    zoom: v.optional(svgZoomMapSchema),
    ...svgMarkEntries,
    pick: v.optional(displayPickSchema),
    legendPick: v.optional(semanticChartPickSchema),
    pickMap: v.optional(svgPickMapSchema),
    data: v.optional(chartDataSchema),
    dataError: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
  }),
  v.check(
    figure => (figure.chartId === undefined) === (figure.zoom === undefined),
    'A zoomable figure names its retained chart.'
  ),
  v.check(figure => checkHasWholeMarks(figure), 'A chart carries all its marks, or why it carries none.')
);

export const chartRedrawSchema = v.pipe(
  v.strictObject({
    kind: v.literal('svg'),
    markup: svgMarkupSchema,
    chartId: chartIdSchema,
    zoom: svgZoomMapSchema,
    ...svgMarkEntries,
    pickMap: v.optional(svgPickMapSchema)
  }),
  v.check(
    figure => (figure.marks === undefined) !== (figure.marksError === undefined),
    'A redraw carries fresh marks, or why it carries none.'
  )
);

const liveFigureDataEntries = {
  pick: v.optional(displayPickSchema),
  legendPick: v.optional(semanticChartPickSchema),
  data: v.optional(chartDataSchema),
  dataError: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
};

/** The spec as JSON text, so it holds plain data by construction and the frame parses it once. */
const vegaLiteDisplaySchema = v.strictObject({
  kind: v.literal('vega-lite'),
  specJson: v.pipe(v.string(), v.maxLength(FIGURE_CAPS['vega-lite'].length)),
  ...liveFigureDataEntries
});

const plotlyDisplaySchema = v.strictObject({
  kind: v.literal('plotly'),
  figureJson: v.pipe(v.string(), v.maxLength(FIGURE_CAPS.plotly.length)),
  plotlyVersion: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
  alt: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))),
  inkColors: v.optional(
    v.strictObject({
      ink: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
      grid: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))
    })
  ),
  ...liveFigureDataEntries
});

/** What a display frame draws. */
export const figureValueSchema = v.variant('kind', [
  svgDisplaySchema,
  vegaLiteDisplaySchema,
  plotlyDisplaySchema
]);

/** What a cell shows: a figure, or a table, which the host shows as page content. */
export const displayValueSchema = v.variant('kind', [
  svgDisplaySchema,
  vegaLiteDisplaySchema,
  plotlyDisplaySchema,
  tableDisplaySchema
]);

/** Recorded figures retain their data, never a live retained-chart capability. */
export const recordedFigureValueSchema = v.variant('kind', [
  v.pipe(
    v.strictObject({
      kind: v.literal('svg'),
      markup: svgMarkupSchema,
      ...svgMarkEntries,
      legendPick: v.optional(semanticChartPickSchema),
      legendMap: v.optional(svgPickMapSchema),
      data: v.optional(recordedChartDataSchema),
      dataError: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
    }),
    v.check(figure => checkHasWholeMarks(figure), 'A chart carries all its marks, or why it carries none.')
  ),
  v.strictObject({
    ...v.omit(vegaLiteDisplaySchema, ['pick', 'data']).entries,
    data: v.optional(recordedChartDataSchema)
  }),
  v.strictObject({
    ...v.omit(plotlyDisplaySchema, ['pick', 'data']).entries,
    data: v.optional(recordedChartDataSchema)
  })
]);

/**
 * A recorded table: its first page, with no live table-query identity, and the hash of the whole table's
 * file when the record kept it.
 */
export const recordedTableDisplaySchema = v.strictObject({
  ...v.omit(tableDisplaySchema, ['tableId']).entries,
  whole: v.optional(recordedHashSchema)
});

/**
 * A recorded figure whose drawing a page loads apart, by the hash of its figure file. It keeps the data
 * the page shows under the drawing, so all around the drawing holds its place before the drawing comes.
 */
export const deferredRecordedFigureSchema = v.strictObject({
  kind: v.literal('figure'),
  hash: recordedHashSchema,
  image: v.optional(
    v.pipe(
      v.strictObject({
        hash: recordedHashSchema,
        description: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
        /** The box widths a picture that isn't native was taken at. */
        widths: v.optional(
          v.pipe(
            v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
            v.minLength(1),
            v.maxLength(MAX_PICTURE_WIDTHS)
          )
        ),
        /**
         * Each capture's height, in the order of `widths`, when the picture is its captures side by side
         * for the page to crop to one. A picture without them draws nothing in a box far from `widths`.
         */
        heights: v.optional(
          v.pipe(v.array(v.pipe(v.number(), v.minValue(1))), v.minLength(1), v.maxLength(MAX_PICTURE_WIDTHS))
        )
      }),
      v.check(
        image => image.heights === undefined || image.heights.length === image.widths?.length,
        'A saved picture names a height for each of its widths.'
      )
    )
  ),
  native: v.optional(recordedNativeDrawingSchema),
  legendPick: v.optional(semanticChartPickSchema),
  data: v.optional(recordedChartDataSchema),
  dataError: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
});

/** A recorded image or table carries no live chart or table-query identity. */
export const recordedDisplayValueSchema = v.variant('kind', [
  ...recordedFigureValueSchema.options,
  recordedTableDisplaySchema
]);

/** Why a display frame drew nothing: its chart library didn't load, or it threw drawing the figure. */
export const displayFailureSchema = v.picklist(['load', 'draw']);

/*
 * Inferred types.
 */

export type ChartLimits = v.InferOutput<typeof chartLimitsSchema>;

export type ChartRedraw = v.InferOutput<typeof chartRedrawSchema>;

export type ChartMark = v.InferOutput<typeof chartMarkSchema>;

export type SvgPickMap = v.InferOutput<typeof svgPickMapSchema>;

export type SvgAxisMap = v.InferOutput<typeof svgAxisMapSchema>;

export type FigureValue = v.InferOutput<typeof figureValueSchema>;

/** A cell's figure, or its table's columns and first page. */
export type DisplayValue = v.InferOutput<typeof displayValueSchema>;

export type RecordedDisplayValue = v.InferOutput<typeof recordedDisplayValueSchema>;

export type RecordedFigureValue = v.InferOutput<typeof recordedFigureValueSchema>;

export type DeferredRecordedFigure = v.InferOutput<typeof deferredRecordedFigureSchema>;

/** A deferred recorded figure as a page shows it: its data under the identity no run issues. */
export type DeferredFigure = Omit<DeferredRecordedFigure, 'data'> & {
  readonly data: FigureValue['data'];
  readonly imageURL?: string;
  /** When the saved picture loads: with the page, or only as a reader nears it. With the page when absent. */
  readonly imageLoading?: 'eager' | 'lazy';
};

/**
 * A library that failed to load stays failed in the frame's document, so only a fresh frame loads it
 * again. A draw that failed fails the same way until the figure changes.
 */
export type DisplayFailure = v.InferOutput<typeof displayFailureSchema>;

/*
 * Helpers.
 */

/**
 * A recorded display as a page draws it before its cell runs. Its table takes an identity no run
 * issues, so a page of rows asked of it then is never mistaken for a live table's.
 */
export function reviveRecordedDisplay(display: RecordedFigureValue): FigureValue;
export function reviveRecordedDisplay(display: RecordedDisplayValue): DisplayValue;
export function reviveRecordedDisplay(
  display: RecordedDisplayValue | DeferredRecordedFigure,
  imageURL?: string
): DisplayValue | DeferredFigure;
export function reviveRecordedDisplay(
  display: RecordedDisplayValue | DeferredRecordedFigure,
  imageURL?: string
): DisplayValue | DeferredFigure {
  if (display.kind === 'table') {
    const {whole: _whole, ...table} = display;
    return {...table, tableId: RECORDED_TABLE_ID};
  }
  const data = display.data === undefined ? undefined : {...display.data, tableId: RECORDED_TABLE_ID};
  if (display.kind === 'svg') {
    const {legendMap, ...figure} = display;
    return {...figure, pickMap: legendMap, data};
  }
  if (display.kind === 'figure' && imageURL !== undefined) {
    return {...display, data, imageURL};
  }
  return {...display, data};
}

/** Preserves display data without granting retained runtime operations. */
export function computeRecordedDisplay(display: DisplayValue): RecordedDisplayValue {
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
  const drawing = computeRecordedDrawing(display);
  const binding = display.pick;
  const legendPick =
    binding?.channels.includes('color') === true
      ? {controlId: binding.controlId, channels: binding.channels, axes: binding.axes}
      : undefined;
  const figure = {...drawing, legendPick};
  const data = display.data;
  if (data === undefined) {
    return {...figure, dataError: display.dataError};
  }
  return {
    ...figure,
    dataError: display.dataError,
    data: {columns: data.columns, rows: data.rows, rowCount: data.rowCount}
  };
}

function computeRecordedDrawing(display: FigureValue) {
  if (display.kind === 'svg') {
    return {
      kind: display.kind,
      markup: display.markup,
      marks: display.marks,
      marksError: display.marksError,
      legendMap: display.pick?.channels.includes('color') === true ? display.pickMap : undefined
    };
  }
  if (display.kind === 'plotly') {
    return {
      kind: display.kind,
      figureJson: display.figureJson,
      plotlyVersion: display.plotlyVersion,
      alt: display.alt,
      inkColors: display.inkColors
    };
  }
  return {kind: display.kind, specJson: display.specJson};
}

function checkHasWholeMarks(figure: {
  readonly marks?: readonly unknown[] | undefined;
  readonly marksError?: string | undefined;
}): boolean {
  return figure.marks === undefined || figure.marksError === undefined;
}

/** Counts the marks and totals their lines' text, stopping as soon as either passes its cap. */
function checkIsWithinMarkCaps(input: unknown): input is readonly unknown[] {
  if (!Array.isArray(input) || input.length > MAX_CHART_MARKS) {
    return false;
  }
  // A running total, so the pass stops at the first mark past the cap rather than copying every line.
  let total = 0;
  for (const mark of input) {
    total += readLinesLength(mark);
    if (total > MAX_MARKS_TEXT_LENGTH) {
      return false;
    }
  }
  return true;
}

/** The text a mark's lines hold, or past every cap for a mark with too many lines or none. */
function readLinesLength(mark: unknown): number {
  const lines: unknown = typeof mark === 'object' && mark !== null ? Reflect.get(mark, 'lines') : undefined;
  if (!Array.isArray(lines) || lines.length > MAX_MARK_LINES) {
    return Infinity;
  }
  return lines.reduce((sum: number, line: unknown) => sum + (typeof line === 'string' ? line.length : 0), 0);
}
