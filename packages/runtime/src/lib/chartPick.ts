import type {ChartPickPart} from '#/schemas/chartPicks.ts';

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
