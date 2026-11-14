import {readPlotlyPointCount} from '#/sandbox/display/plotlyModel.ts';
import type {ChartPoint} from '#/schemas/chartPicks.ts';

/*
 * Types.
 */

/** The original input identity shared by the native source and the drawn graph. */
export type PlotlyPointIdentity = {
  readonly rowCount: number;
  readonly traceCount: number;
  readonly readTraceCount: (series: number) => number | undefined;
  readonly toFlat: (point: ChartPoint) => ChartPoint | undefined;
  readonly toNative: (point: ChartPoint) => ChartPoint | undefined;
};

/*
 * Helpers.
 */

/** Preserves original input indices across traces, including hidden traces and empty ones. */
export function createPlotlyPointIdentity(traces: readonly unknown[]): PlotlyPointIdentity {
  const starts: number[] = [];
  let rowCount = 0;
  for (const trace of traces) {
    if (typeof trace !== 'object' || trace === null || Array.isArray(trace)) {
      throw new TypeError('A Plotly point pick needs a figure with object traces.');
    }
    starts.push(rowCount);
    rowCount += readPlotlyPointCount(trace as Readonly<Record<string, unknown>>);
    if (!Number.isSafeInteger(rowCount)) {
      throw new RangeError('The Plotly point source has too many rows.');
    }
  }
  return {
    rowCount,
    traceCount: starts.length,
    readTraceCount: (series: number) => {
      const start = starts[series];
      return start === undefined ? undefined : (starts[series + 1] ?? rowCount) - start;
    },
    toFlat: (point: ChartPoint): ChartPoint | undefined => {
      const start = starts[point.series];
      const end = starts[point.series + 1] ?? rowCount;
      if (
        start === undefined ||
        !Number.isSafeInteger(point.index) ||
        point.index < 0 ||
        point.index >= end - start
      ) {
        return undefined;
      }
      return {series: 0, index: start + point.index};
    },
    toNative: (point: ChartPoint) => readNativePoint(starts, rowCount, point)
  };
}

/*
 * Helpers.
 */

function readNativePoint(
  starts: readonly number[],
  rowCount: number,
  point: ChartPoint
): ChartPoint | undefined {
  if (
    point.series !== 0 ||
    !Number.isSafeInteger(point.index) ||
    point.index < 0 ||
    point.index >= rowCount
  ) {
    return undefined;
  }
  let first = 0;
  let last = starts.length - 1;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (point.index < (starts[middle + 1] ?? rowCount)) {
      last = middle;
    } else {
      first = middle + 1;
    }
  }
  const start = starts[first];
  return start === undefined ? undefined : {series: first, index: point.index - start};
}
