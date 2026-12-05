import type {ChartCategory} from '#/schemas/chartPicks.ts';

/*
 * Types.
 */

/** An authored channel with the source rows in its data scope. */
export type VegaEncoding = {
  readonly definition: Readonly<Record<string, unknown>>;
  readonly rows: readonly unknown[] | undefined;
};

/*
 * Constants.
 */

/** A plain day, as a data cell or an ISO date writes it. */
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a channel with the rows inherited by its authored Vega-Lite view. */
export function readVegaEncoding(spec: unknown, channel: string): VegaEncoding | undefined {
  return findVegaEncoding(spec, channel, undefined, undefined);
}

/*
 * Helpers.
 */

/** Reads inline values or a named dataset in the view's data scope. */
export function readVegaDataRows(
  spec: Readonly<Record<string, unknown>>,
  datasets: unknown
): readonly unknown[] | undefined {
  const data = checkIsRecord(spec.data) ? spec.data : undefined;
  const rows =
    data?.values ??
    (typeof data?.name === 'string' && checkIsRecord(datasets) ? datasets[data.name] : undefined);
  return Array.isArray(rows) ? rows : undefined;
}

/** Missing rows carry no temporal kind. A single scan avoids allocating a chart column. */
export function checkVegaFieldHoldsDays(field: unknown, rows: readonly unknown[] | undefined): boolean {
  if (typeof field !== 'string' || rows === undefined) {
    return false;
  }
  let hasDay = false;
  for (const row of rows) {
    const value = checkIsRecord(row) ? row[field] : undefined;
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || !DAY_PATTERN.test(value)) {
      return false;
    }
    hasDay = true;
  }
  return hasDay;
}

/** Keeps numeric-looking text distinct from numbers in discrete domains. */
export function toVegaCategory(value: unknown): ChartCategory {
  if (typeof value === 'number') {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return String(value);
}

/** Normalizes date-valued scale inversions to epoch milliseconds. */
export function toVegaNumber(value: unknown): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  return Number(value);
}

function findVegaEncoding(
  spec: unknown,
  channel: string,
  inheritedRows: readonly unknown[] | undefined,
  inheritedDatasets: unknown
): VegaEncoding | undefined {
  if (!checkIsRecord(spec)) {
    return undefined;
  }
  const datasets = spec.datasets ?? inheritedDatasets;
  const rows = Object.hasOwn(spec, 'data') ? readVegaDataRows(spec, datasets) : inheritedRows;
  const definition = checkIsRecord(spec.encoding) ? spec.encoding[channel] : undefined;
  if (checkIsRecord(definition)) {
    return {definition, rows};
  }
  return (
    findVegaEncoding(spec.spec, channel, rows, datasets) ??
    findComposedEncoding(spec, channel, rows, datasets)
  );
}

function findComposedEncoding(
  spec: Readonly<Record<string, unknown>>,
  channel: string,
  rows: readonly unknown[] | undefined,
  datasets: unknown
): VegaEncoding | undefined {
  for (const key of ['layer', 'concat', 'hconcat', 'vconcat'] as const) {
    const views = spec[key];
    if (!Array.isArray(views)) {
      continue;
    }
    for (const view of views) {
      const found = findVegaEncoding(view, channel, rows, datasets);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

function checkIsRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
