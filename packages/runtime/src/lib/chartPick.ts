import {formatReadableNumber} from '@typerionlabs/format/numbers';

import type {
  ChartBins,
  ChartCategory,
  ChartPickAxis,
  ChartPickChannel,
  ChartPickPart,
  PickOption
} from '#/schemas/chartPicks.ts';

const ALL: ChartPickPart = {kind: 'all'};

/** A day's length, for a time axis whose data are days. */
const DAY_MS = 86_400_000;

/** How a picked day reads, `27 Oct 2026` in `en-GB`, on the clock of the data, which is UTC for a day. */
const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {...DAY_OPTIONS, hour: '2-digit', minute: '2-digit'};

/** At most this many categories are named one by one. More are counted. */
const NAMED_CATEGORIES = 4;

/** The channels a chart's `pick` option runs along, in the order its parts come. */
export function computePickChannels(pick: 'x' | 'y' | 'xy' | 'color'): readonly ('x' | 'y' | 'color')[];
export function computePickChannels(pick: PickOption): readonly ChartPickChannel[];
export function computePickChannels(pick: PickOption): readonly ChartPickChannel[] {
  return pick === 'xy' ? ['x', 'y'] : [pick];
}

/**
 * The whole bins nearest a range, at least one, as a twin's slider or a typed end takes them: each end
 * moves to its nearest edge.
 */
export function computeSnappedBinRange(bins: ChartBins, start: number, end: number): ChartPickPart {
  const {edges} = bins;
  const nearest = (at: number): number =>
    edges.reduce((best, edge) => {
      if (Math.abs(edge - at) < Math.abs(best - at)) {
        return edge;
      }
      return best;
    }, edges[0] ?? at);
  const [low, high] = [nearest(Math.min(start, end)), nearest(Math.max(start, end))];
  if (low !== high) {
    return computeBinRange(bins, low, high);
  }
  // Both ends at one edge take the bin past it, or before it at the last edge.
  const index = edges.indexOf(low);
  const next = edges[index + 1];
  return next === undefined
    ? computeBinRange(bins, edges[index - 1] ?? low, low)
    : computeBinRange(bins, low, next);
}

/** The width every bin shares, or `undefined` when their widths differ. */
export function computeBinWidth(bins: ChartBins): number | undefined {
  const {edges} = bins;
  const width = (edges[1] ?? 0) - (edges[0] ?? 0);
  const isEven = edges.every(
    (edge, index) => index === 0 || Math.abs(edge - (edges[index - 1] ?? 0) - width) <= Math.abs(width) * 1e-9
  );
  return edges.length >= 2 && isEven ? width : undefined;
}

/**
 * The bins from the edge `from` to the edge `to`, as a range that holds what their bars count: an end
 * where a value belongs to the bin past it is left open, unless it is the axis's own end.
 */
export function computeBinRange(bins: ChartBins, from: number, to: number): ChartPickPart {
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  if (bins.closed === 'start' && high < (bins.edges.at(-1) ?? high)) {
    return {kind: 'range', range: [low, high], open: 'end'};
  }
  if (bins.closed === 'end' && low > (bins.edges[0] ?? low)) {
    return {kind: 'range', range: [low, high], open: 'start'};
  }
  return {kind: 'range', range: [low, high]};
}

/** A pick of points as a cell reads it: the picked marks' rows, none until a pick. */
export function computePointsValue(rows: readonly unknown[]) {
  return {isPicked: rows.length > 0, rows};
}

/**
 * A point pick as a cell reads it: the picked mark's row and x, both `undefined` until a pick, and
 * `contains`, true for the picked x alone, so a filter keeps no row until a pick.
 */
export function computePointValue({
  isPicked,
  row,
  x
}: {
  readonly isPicked: boolean;
  readonly row: unknown;
  readonly x: unknown;
}) {
  return {
    isPicked,
    row: isPicked ? (row ?? undefined) : undefined,
    x: isPicked ? (x ?? undefined) : undefined,
    contains: (value: unknown) => isPicked && checkIsSameValue(value, x)
  };
}

/**
 * Hold a pick to the current axes. A closed range covering the extent becomes everything, while
 * explicit category selections, including empty ones, remain selections.
 */
export function clampPick(
  axes: readonly ChartPickAxis[],
  pick: readonly ChartPickPart[]
): readonly ChartPickPart[] {
  return axes.map((axis, index) => clampPart(axis, pick[index] ?? ALL));
}

/** True when two picks are the same, part by part. */
export function checkIsSamePick(first: readonly ChartPickPart[], second: readonly ChartPickPart[]): boolean {
  return first.length === second.length && first.every((part, index) => checkIsSamePart(part, second[index]));
}

/**
 * Whether a value lies in a part: anything lies in everything, a number or a time in a range, ends
 * included but an open one, and a category in the picked categories. A time is compared in
 * milliseconds.
 */
export function checkPartContains(part: ChartPickPart, value: unknown): boolean {
  if (part.kind === 'all') {
    return true;
  }
  if (part.kind === 'range') {
    const at = value instanceof Date ? value.getTime() : value;
    if (typeof at !== 'number') {
      return false;
    }
    const isPastStart = part.open === 'start' ? at > part.range[0] : at >= part.range[0];
    const isBeforeEnd = part.open === 'end' ? at < part.range[1] : at <= part.range[1];
    return isPastStart && isBeforeEnd;
  }
  if (part.kind === 'categories') {
    return part.categories.some(category => category === value || String(category) === String(value));
  }
  return false;
}

/**
 * A pick in words, in `locale`, for a screen reader and the twins: `Day: 27 Oct 2026 to 29 Oct 2026`,
 * `Kind: sunny, wet`, or `Year: everything`.
 */
export function formatPick(
  axes: readonly ChartPickAxis[],
  pick: readonly ChartPickPart[],
  locale: string
): string {
  return axes
    .map((axis, index) => `${axis.title}: ${formatPart(axis, pick[index] ?? ALL, locale)}`)
    .join('; ');
}

/** A value on an axis in words, in `locale`: a number, a day or a time, or a category as it reads. */
export function formatAxisValue(axis: ChartPickAxis, value: number | ChartCategory, locale: string): string {
  if (axis.kind === 'time' && typeof value === 'number') {
    return new Intl.DateTimeFormat(locale, axis.isDays ? DAY_OPTIONS : TIME_OPTIONS).format(value);
  }
  if (typeof value === 'number') {
    return formatReadableNumber(value, locale);
  }
  return value;
}

/** Whether a value is the picked one: a time by its moment, and a number or text by its text. */
function checkIsSameValue(value: unknown, picked: unknown): boolean {
  if (value instanceof Date || picked instanceof Date) {
    return toTime(value) === toTime(picked);
  }
  return value === picked || (checkIsWord(value) && checkIsWord(picked) && String(value) === String(picked));
}

function checkIsWord(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

function toTime(value: unknown): number {
  return value instanceof Date ? value.getTime() : Number(value);
}
function clampPart(axis: ChartPickAxis, part: ChartPickPart): ChartPickPart {
  if (part.kind === 'range' && (axis.kind === 'number' || axis.kind === 'time')) {
    return clampRange(axis, part);
  }
  if (part.kind === 'categories' && axis.kind === 'category') {
    const picked = new Set(part.categories.map(category => String(category)));
    const kept = axis.categories.filter(category => picked.has(String(category)));
    return {kind: 'categories', categories: kept};
  }
  if ((part.kind === 'points' || part.kind === 'point') && axis.kind === part.kind) {
    return part;
  }
  return ALL;
}

function clampRange(
  axis: Extract<ChartPickAxis, {kind: 'number' | 'time'}>,
  part: Extract<ChartPickPart, {kind: 'range'}>
): ChartPickPart {
  const [low, high] = axis.extent;
  const start = Math.max(low, computeSnappedRangeValue(axis, Math.min(part.range[0], part.range[1])));
  const end = Math.min(high, computeSnappedRangeValue(axis, Math.max(part.range[0], part.range[1])));
  const open = computeClampedOpen(part, start, end);
  if (start > end || (start <= low && end >= high && open === undefined)) {
    return ALL;
  }
  const clamped: Extract<ChartPickPart, {kind: 'range'}> = {kind: 'range', range: [start, end]};
  if (open !== undefined) {
    clamped.open = open;
  }
  return clamped;
}

function computeSnappedRangeValue(
  axis: Extract<ChartPickAxis, {kind: 'number' | 'time'}>,
  value: number
): number {
  if (axis.kind === 'time' && axis.isDays) {
    return Math.round(value / DAY_MS) * DAY_MS;
  }
  return value;
}

/** An open boundary belongs to its original threshold, not a tighter data extent. */
function computeClampedOpen(
  part: Extract<ChartPickPart, {kind: 'range'}>,
  start: number,
  end: number
): 'start' | 'end' | undefined {
  if (part.open === 'start' && start <= part.range[0]) {
    return 'start';
  }
  if (part.open === 'end' && end >= part.range[1]) {
    return 'end';
  }
  return undefined;
}

function formatPart(axis: ChartPickAxis, part: ChartPickPart, locale: string): string {
  if (part.kind === 'range') {
    return `${formatAxisValue(axis, part.range[0], locale)} to ${formatAxisValue(axis, part.range[1], locale)}`;
  }
  if (part.kind === 'categories') {
    const names = part.categories.map(category => formatAxisValue(axis, category, locale));
    return names.length <= NAMED_CATEGORIES ? names.join(', ') : `${names.length} picked`;
  }
  if (part.kind === 'points') {
    return part.points.length === 1 ? '1 point' : `${part.points.length} points`;
  }
  if (part.kind === 'point') {
    return '1 point';
  }
  return 'everything';
}

function checkIsSamePart(first: ChartPickPart, second: ChartPickPart | undefined): boolean {
  if (second === undefined || first.kind !== second.kind) {
    return false;
  }
  return JSON.stringify(first) === JSON.stringify(second);
}
