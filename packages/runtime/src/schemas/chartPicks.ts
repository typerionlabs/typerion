import * as v from 'valibot';

import {MAX_CONTROL_LABEL_LENGTH} from '#/schemas/controls.ts';
import {FIGURE_CAPS} from '#/schemas/displays.ts';

/*
 * Constants.
 */

const BUDGET = FIGURE_CAPS['vega-lite'].length;

/** Shared calendars and Python datetimes support years 1 through 9999. */
const TIME_PICK_EXTENT = [
  Date.parse('0001-01-01T00:00:00Z'),
  Date.parse('9999-12-31T23:59:59.999Z')
] as const;

/*
 * Schemas.
 */

const finite = v.pipe(v.number(), v.finite());
const index = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const title = v.pipe(v.string(), v.maxLength(MAX_CONTROL_LABEL_LENGTH));
export const chartPickTimeSchema = v.pipe(
  finite,
  v.integer('Time picks use whole milliseconds.'),
  v.check(
    value => value >= TIME_PICK_EXTENT[0] && value <= TIME_PICK_EXTENT[1],
    'Time picks support years 1–9999.'
  )
);
const pair = v.pipe(
  v.strictTuple([finite, finite]),
  v.check(value => value[0] <= value[1]),
  v.readonly()
);
const datePair = v.pipe(
  v.strictTuple([chartPickTimeSchema, chartPickTimeSchema]),
  v.check(value => value[0] <= value[1]),
  v.readonly()
);
const chartCategorySchema = v.union([v.pipe(v.string(), v.maxLength(BUDGET)), finite]);
const categories = v.pipe(
  v.custom<readonly unknown[]>(checkTextBudget),
  v.array(chartCategorySchema),
  v.readonly()
);
const colors = v.pipe(
  v.custom<readonly unknown[]>(checkTextBudget),
  v.array(v.pipe(v.string(), v.maxLength(BUDGET))),
  v.readonly()
);
const chartBinsSchema = v.strictObject({
  edges: v.pipe(
    bounded(finite),
    v.check(edges => edges.length >= 2 && edges.every((edge, i) => i === 0 || edge > edges[i - 1]!))
  ),
  closed: v.picklist(['start', 'end'])
});
const chartPointSchema = v.strictObject({series: index, index});
export const chartPickPartSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('all')}),
  v.strictObject({kind: v.literal('range'), range: pair, open: v.optional(v.picklist(['start', 'end']))}),
  v.strictObject({kind: v.literal('categories'), categories}),
  v.strictObject({kind: v.literal('point'), point: chartPointSchema}),
  v.strictObject({kind: v.literal('points'), points: bounded(chartPointSchema)})
]);
export const chartPickAxisSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('number'),
    channel: v.picklist(['x', 'y', 'color']),
    title,
    extent: pair,
    bins: v.optional(chartBinsSchema)
  }),
  v.strictObject({
    kind: v.literal('time'),
    channel: v.picklist(['x', 'y', 'color']),
    title,
    extent: datePair,
    isDays: v.boolean()
  }),
  v.strictObject({
    kind: v.literal('category'),
    channel: v.picklist(['x', 'y', 'color']),
    title,
    categories,
    isOrdered: v.boolean(),
    colors: v.optional(colors)
  }),
  v.strictObject({kind: v.literal('point'), channel: v.literal('point'), title}),
  v.strictObject({kind: v.literal('points'), channel: v.literal('points'), title})
]);
export type ChartCategory = v.InferOutput<typeof chartCategorySchema>;
export type ChartPickPart = v.InferOutput<typeof chartPickPartSchema>;
export type ChartPickAxis = v.InferOutput<typeof chartPickAxisSchema>;

/*
 * Helpers.
 */

function bounded<T extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(item: T, max = BUDGET) {
  return v.pipe(
    v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= max),
    v.array(item),
    v.readonly()
  );
}

function checkTextBudget(input: unknown): input is readonly unknown[] {
  if (!Array.isArray(input) || input.length > BUDGET) {
    return false;
  }
  // Accumulate without copying, and stop before visiting the next entry after the budget is exceeded.
  let total = 0;
  for (const value of input) {
    if (typeof value === 'string') {
      total += value.length;
      if (total > BUDGET) {
        return false;
      }
    }
  }
  return true;
}
