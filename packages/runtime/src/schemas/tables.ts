/*
 * A cell's table as it crosses between the runtime and the host: its columns, a page of rows as text,
 * what a reader asks it to show, and what they pick. The whole table stays with the cell, so each
 * message holds one page, within caps a forged one can't pass. A record may keep a whole table too, as
 * a file of its own.
 */

import * as v from 'valibot';

import {checkPickMetadataBudget} from '#/lib/chartPickAdmission.ts';
import {bindingIdSchema, chartPointSchema, chartPointsSchema} from '#/schemas/chartPicks.ts';
import {controlIdSchema} from '#/schemas/controls.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';

/*
 * Constants.
 */

/** A table's first page, which travels with its display. Later pages are asked for. */
export const FIRST_PAGE_SIZE = 10;

/** The most rows a page holds, so a page is a page, whatever size the host asks for. */
const MAX_PAGE_SIZE = 100;

export const MAX_TABLE_COLUMNS = 200;

/** A cell's text on a page is cut to this, with an ellipsis. Search, filters and sorting read it whole. */
export const MAX_CELL_TEXT_LENGTH = 1000;

/**
 * The most row identities one message names: a page's every kept row, a reader's picks, or the rows
 * they add to or remove from a match. Past it a page carries none, and a reader who picks every row
 * the filter shows picks a match instead, which has no cap on matched rows.
 */
export const MAX_ROW_IDS = 10_000;

/** A row's identity is its text up to this. A longer one is named by a hash of it instead. */
export const MAX_ROW_ID_LENGTH = 1000;

/** The most text the row identities of one message hold, in all. */
export const MAX_ROW_IDS_LENGTH = 1_000_000;

export const SELECT_MODES = ['one', 'many'] as const;

/**
 * The most JSON text a recorded whole table holds. A record keeps each table up to this, so a reader
 * answers from it before the cell runs, and leaves a bigger one to its runtime.
 */
export const MAX_RECORDED_TABLE_LENGTH = 2_000_000;

/** The numbers JSON can't carry, written as their names. */
export const NON_FINITE_NUMBERS = ['Infinity', '-Infinity', 'NaN'] as const;

/*
 * Schemas.
 */

const textSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

const tableColumnSchema = v.strictObject({name: textSchema, align: v.picklist(['start', 'end'])});

const tableColumnsSchema = computeCappedList(tableColumnSchema, MAX_TABLE_COLUMNS);

/** One more than the cap, for the ellipsis a cut text ends with. */
const cellTextSchema = v.pipe(v.string(), v.maxLength(MAX_CELL_TEXT_LENGTH + 1));

const textRowSchema = computeCappedList(cellTextSchema, MAX_TABLE_COLUMNS);

const textRowsSchema = computeCappedList(textRowSchema, MAX_PAGE_SIZE);

const rowCountSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Capped by count, and then by the text they hold in all. */
export const rowIdsSchema = v.pipe(
  computeCappedList(v.string(), MAX_ROW_IDS),
  v.check(
    rowIds => rowIds.reduce((total, rowId) => total + rowId.length, 0) <= MAX_ROW_IDS_LENGTH,
    'A list of row identities holds at most its cap of text.'
  )
);

const tableIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const pageRowIdsSchema = computeCappedList(v.pipe(v.string(), v.maxLength(MAX_ROW_ID_LENGTH)), MAX_PAGE_SIZE);

const pagePointsSchema = computeCappedList(chartPointSchema, MAX_PAGE_SIZE);

const pointProjectionObjectSchema = v.strictObject({
  tableId: tableIdSchema,
  controlId: controlIdSchema,
  bindingId: bindingIdSchema,
  only: v.optional(chartPointsSchema)
});
const pointProjectionSchema = v.pipe(
  v.custom<v.InferInput<typeof pointProjectionObjectSchema>>(input =>
    checkPickMetadataBudget(input, 'projection')
  ),
  pointProjectionObjectSchema
);

/** How a reader picks rows: one or many, each known by its `key` column's text, or by all of its text. */
const tableSelectionSchema = v.strictObject({
  mode: v.picklist(SELECT_MODES),
  key: v.optional(textSchema)
});

export const tableDisplaySchema = v.strictObject({
  kind: v.literal('table'),
  columns: tableColumnsSchema,
  rows: textRowsSchema,
  rowCount: rowCountSchema,
  /** Which table of the cell's this is, so a page of an earlier run's table is told from this one's. */
  tableId: tableIdSchema,
  selection: v.optional(tableSelectionSchema),
  /** Each shown row's identity, for a table a reader selects from, since a row's text may be cut. */
  pageRowIds: v.optional(pageRowIdsSchema)
});

export const chartDataSchema = v.pipe(
  v.strictObject({
    ...v.omit(tableDisplaySchema, ['kind', 'selection', 'pageRowIds']).entries,
    pagePoints: v.optional(pagePointsSchema)
  }),
  v.check(page => checkArePagePointsAligned(page), 'Each displayed row must name its own chart point.')
);

export const recordedChartDataSchema = v.omit(tableDisplaySchema, [
  'kind',
  'selection',
  'pageRowIds',
  'tableId'
]);

/** A recorded number: a finite one as itself, any other as its name, and a missing one as `null`. */
const recordedNumberSchema = v.nullable(
  v.union([v.pipe(v.number(), v.finite()), v.picklist(NON_FINITE_NUMBERS)])
);

/**
 * A recorded column: its every cell's whole text, `null` where a value is missing, and each cell's
 * number where any has one.
 */
const recordedColumnSchema = v.strictObject({
  ...tableColumnSchema.entries,
  texts: computeCappedList(v.nullable(v.string()), MAX_RECORDED_TABLE_LENGTH),
  numbers: v.optional(computeCappedList(recordedNumberSchema, MAX_RECORDED_TABLE_LENGTH))
});

/** A whole table as a record keeps it, column by column, so search, filters and sorting read it all. */
export const recordedTableSchema = v.pipe(
  v.strictObject({
    rowCount: v.pipe(rowCountSchema, v.maxValue(MAX_RECORDED_TABLE_LENGTH)),
    columns: computeCappedList(recordedColumnSchema, MAX_TABLE_COLUMNS)
  }),
  v.check(
    table =>
      table.columns.every(
        column =>
          column.texts.length === table.rowCount &&
          (column.numbers === undefined || column.numbers.length === table.rowCount)
      ),
    'Each recorded column holds one cell per row.'
  )
);

const columnFilterSchema = v.variant('kind', [
  v.strictObject({column: textSchema, kind: v.literal('text'), contains: textSchema}),
  v.strictObject({
    column: textSchema,
    kind: v.literal('range'),
    min: v.optional(v.pipe(v.number(), v.finite())),
    max: v.optional(v.pipe(v.number(), v.finite()))
  })
]);

/** Kept when its text appears in any column, ignoring case. Empty keeps every row. */
const searchSchema = textSchema;

/** Each column's filter. A row is kept when it passes all of them. */
const columnFiltersSchema = computeCappedList(columnFilterSchema, MAX_TABLE_COLUMNS);

/**
 * Every row a search and filters keep, plus explicitly included rows, minus excluded rows. Exclusions
 * win when an identity appears in both lists. The match resolves again after each run, so new rows
 * passing the filter are picked without naming their identities.
 */
export const tableMatchSchema = v.strictObject({
  search: searchSchema,
  filters: columnFiltersSchema,
  exceptRowIds: rowIdsSchema,
  includeRowIds: v.optional(rowIdsSchema)
});

export const tableQuerySchema = v.strictObject({
  search: searchSchema,
  filters: columnFiltersSchema,
  /** The order, the first column first, ties broken by the next. Empty keeps the table's own. */
  sorting: computeCappedList(
    v.strictObject({column: textSchema, isDescending: v.boolean()}),
    MAX_TABLE_COLUMNS
  ),
  pageIndex: rowCountSchema,
  pageSize: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PAGE_SIZE)),
  /**
   * Asks for every kept row's identity too, for a table a reader selects from: its header selects every
   * row the filter shows, and its footer counts the picks the filter hides.
   */
  withRowIds: v.optional(v.strictObject({key: v.optional(textSchema)})),
  /**
   * Asks which rows the reader picked too, for a table a reader selects from, as the runtime resolved
   * their picks, so a match draws its checks without naming its rows.
   */
  withPicks: v.optional(v.literal(true)),
  /** Projects original chart points, optionally restricting the view without changing the pick. */
  pointProjection: v.optional(pointProjectionSchema)
});

const tablePageObjectSchema = v.strictObject({
  rows: textRowsSchema,
  rowCount: rowCountSchema,
  /** The table this page is of, as its display named it. */
  tableId: tableIdSchema,
  /** Each row's identity, when asked for with `withRowIds`, since a row's text may be cut. */
  pageRowIds: v.optional(pageRowIdsSchema),
  /** Every kept row's identity, in the query's order, when asked for and within the caps. */
  rowIds: v.optional(rowIdsSchema),
  /** Whether each row of the page is picked, when asked for with `withPicks`. */
  pagePicked: v.optional(computeCappedList(v.boolean(), MAX_PAGE_SIZE)),
  /** How many picked rows the search and filters keep, and how many the table holds in all. */
  pickedCount: v.optional(v.strictObject({kept: rowCountSchema, total: rowCountSchema})),
  pagePoints: v.optional(pagePointsSchema),
  rowPoints: v.optional(chartPointsSchema)
});

export const tablePageSchema = v.pipe(
  v.custom<v.InferInput<typeof tablePageObjectSchema>>(input => checkPickMetadataBudget(input, 'page')),
  tablePageObjectSchema,
  v.check(page => checkArePagePointsAligned(page), 'Each displayed row must name its own chart point.'),
  v.check(
    page => checkAreRowPointsComplete(page),
    'A matching point projection must include every matching row.'
  )
);

/*
 * Inferred types.
 */

export type TableColumn = v.InferOutput<typeof tableColumnSchema>;

export type TableSelection = v.InferOutput<typeof tableSelectionSchema>;

/**
 * What a reader asked a table to show: a search over every column, filters, an order, and one page.
 * A text filter keeps rows whose text holds its `contains`, ignoring case. A range filter keeps rows
 * whose number lies between its ends, both included, and an open end keeps everything past it.
 */
export type TableQuery = v.InferOutput<typeof tableQuerySchema>;

/** Matched or explicitly included rows, minus `exceptRowIds`, which wins on overlap. */
export type TableMatch = v.InferOutput<typeof tableMatchSchema>;

/** One page of a table as a query left it, with how many rows the search and filters kept in all. */
export type TablePage = v.InferOutput<typeof tablePageSchema>;

/** A table's raw backing, read only for the rows and columns a page, filter or pick needs. */
export type TableData = {
  /** Which table of the cell's this is, counted across every table the runtime made. */
  readonly tableId: number;
  readonly columns: readonly TableColumn[];
  readonly rowCount: number;
  readonly readCell: (row: number, column: number) => string | undefined;
  readonly readNumber: (row: number, column: number) => number | undefined;
};

/*
 * Helpers.
 */

function checkArePagePointsAligned(page: {
  readonly rows: readonly unknown[];
  readonly pagePoints?: readonly unknown[] | undefined;
}): boolean {
  return page.pagePoints === undefined || page.pagePoints.length === page.rows.length;
}

function checkAreRowPointsComplete(page: {
  readonly rowCount: number;
  readonly rowPoints?: readonly unknown[] | undefined;
}): boolean {
  return page.rowPoints === undefined || page.rowPoints.length === page.rowCount;
}

/** A list of at most `max` items, its length checked first, so a forged list of millions costs nothing. */
function computeCappedList<T extends v.GenericSchema>(item: T, max: number) {
  return v.pipe(
    v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= max),
    v.array(item)
  );
}
