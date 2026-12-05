import {markCalendarDate} from '@typerionlabs/format/temporal';
import * as v from 'valibot';

import {checkPartContains, computePointsValue, computePointValue} from '#/lib/chartPick.ts';
import {checkIsReaderFileLeaf} from '#/sandbox/nativeLeaf.ts';
import {chartPickAxisSchema, chartPickPartSchema, chartPickTimeSchema} from '#/schemas/chartPicks.ts';
import type {ChartCategory, ChartPickAxis, ChartPickPart} from '#/schemas/chartPicks.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';

/*
 * Types.
 */

/** Along one axis or a legend. A time axis's values are `Date`s. */
type Pick = {
  /** True once the reader has picked. Until then the pick is everything. */
  readonly isPicked: boolean;
  /** On a number or time axis, low then high: the axis's whole extent until the reader picks. */
  readonly range: readonly [unknown, unknown] | undefined;
  /** On a category axis or a legend, the picked categories: all of them until the reader picks. */
  readonly categories: readonly ChartCategory[] | undefined;
  readonly contains: (value: unknown) => boolean;
};

/** Along both axes of a chart picked with `'xy'`. */
type PickXY = {
  readonly isPicked: boolean;
  readonly x: Pick;
  readonly y: Pick;
  readonly contains: (x: unknown, y: unknown) => boolean;
};

export type PickData =
  | {readonly kind: 'axis'; readonly axis: ChartPickAxis | undefined; readonly part: ChartPickPart}
  | {
      readonly kind: 'xy';
      readonly x: {
        readonly kind: 'axis';
        readonly axis: ChartPickAxis | undefined;
        readonly part: ChartPickPart;
      };
      readonly y: {
        readonly kind: 'axis';
        readonly axis: ChartPickAxis | undefined;
        readonly part: ChartPickPart;
      };
    }
  | {readonly kind: 'point'; readonly isPicked: boolean; readonly row: unknown; readonly x: unknown}
  | {readonly kind: 'points'; readonly rows: readonly unknown[]};
type AxisData = Extract<PickData, {kind: 'axis'}>;

type PayloadPreflight = {budget: {remaining: number}; seen: WeakSet<object>};

/*
 * Constants.
 */

export const PICK_PREFLIGHT_WORK_LIMIT = FIGURE_CAPS['vega-lite'].length * 8;

const pickData = new WeakMap<object, PickData>();

/** Where a notebook's TypeScript finds the pick types. */
const VIEW_MODULE = "import('typerion:view')";

/*
 * Helpers.
 */

export function readPickData(value: unknown): PickData | undefined {
  return typeof value === 'object' && value !== null ? pickData.get(value) : undefined;
}

export function registerPickValue(target: object, data: PickData): void {
  pickData.set(target, data);
}

export function parsePickData(
  value: unknown,
  budget: {remaining: number} = {remaining: PICK_PREFLIGHT_WORK_LIMIT}
): PickData | undefined {
  const data = parsePickEnvelope(value, budget, 0);
  if (data?.kind !== 'point' && data?.kind !== 'points') {
    return data;
  }
  return checkPickPayloadDates(data, {budget, seen: new WeakSet()}) ? data : undefined;
}

function parsePickEnvelope(value: unknown, budget: {remaining: number}, depth: number): PickData | undefined {
  if (depth > 1 || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length > 4 || !chargeWork(budget, keys.length)) {
    return undefined;
  }
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Object.values(fields).some(field => !('value' in field))) {
    return undefined;
  }
  return parsePickFields(fields, keys, budget, depth);
}

const PICK_ENVELOPE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  axis: ['kind', 'axis', 'part'],
  xy: ['kind', 'x', 'y'],
  point: ['kind', 'isPicked', 'row', 'x'],
  points: ['kind', 'rows']
};

function parsePickFields(
  fields: PropertyDescriptorMap,
  keys: readonly string[],
  budget: {remaining: number},
  depth: number
): PickData | undefined {
  const kind: unknown = fields.kind?.value;
  if (typeof kind !== 'string' || !Object.hasOwn(PICK_ENVELOPE_FIELDS, kind)) {
    return undefined;
  }
  const expected = PICK_ENVELOPE_FIELDS[kind]!;
  if (keys.length !== expected.length || !expected.every(name => keys.includes(name))) {
    return undefined;
  }
  return parsePickVariant(kind, fields, budget, depth);
}

function parsePickVariant(
  kind: string,
  fields: PropertyDescriptorMap,
  budget: {remaining: number},
  depth: number
): PickData | undefined {
  switch (kind) {
    case 'axis':
      return parseAxisData(fields.axis?.value, fields.part?.value, budget);
    case 'xy':
      return parseXYData(fields, budget, depth);
    case 'point':
      return parsePointData(fields);
    case 'points':
      return parsePointsData(fields.rows?.value, budget);
    default:
      return undefined;
  }
}

function parsePointData(fields: PropertyDescriptorMap): PickData | undefined {
  if (typeof fields.isPicked?.value !== 'boolean') {
    return undefined;
  }
  return {kind: 'point', isPicked: fields.isPicked.value, row: fields.row?.value, x: fields.x?.value};
}

function parseXYData(
  fields: PropertyDescriptorMap,
  budget: {remaining: number},
  depth: number
): PickData | undefined {
  const x = parsePickEnvelope(fields.x?.value, budget, depth + 1);
  const y = parsePickEnvelope(fields.y?.value, budget, depth + 1);
  return x?.kind === 'axis' && y?.kind === 'axis' ? {kind: 'xy', x, y} : undefined;
}

function parsePointsData(rows: unknown, budget: {remaining: number}): PickData | undefined {
  if (
    !Array.isArray(rows) ||
    rows.length > FIGURE_CAPS['vega-lite'].length ||
    !chargeWork(budget, rows.length)
  ) {
    return undefined;
  }
  return {kind: 'points', rows};
}

function parseAxisData(axis: unknown, part: unknown, budget: {remaining: number}): AxisData | undefined {
  const state = {budget, active: new WeakSet<object>()};
  if (!parseHasDataProperties(axis, 'record', state) || !parseHasDataProperties(part, 'record', state)) {
    return undefined;
  }
  const parsedPart = v.safeParse(chartPickPartSchema, part);
  const parsedAxis = axis === undefined ? undefined : v.safeParse(chartPickAxisSchema, axis);
  if (!parsedPart.success || (parsedAxis !== undefined && !parsedAxis.success)) {
    return undefined;
  }
  const checkedAxis = parsedAxis?.output;
  assertAxisCalendar(checkedAxis, parsedPart.output);
  return {kind: 'axis', axis: checkedAxis, part: parsedPart.output};
}

function assertAxisCalendar(axis: ChartPickAxis | undefined, part: ChartPickPart): void {
  if (axis?.kind === 'time' && part.kind === 'range') {
    assertCalendarTime(part.range[0]);
    assertCalendarTime(part.range[1]);
  }
}

function chargeWork(budget: {remaining: number}, work: number): boolean {
  budget.remaining -= work;
  return budget.remaining >= 0;
}

/**
 * The TypeScript type a pick along an axis reads as, such as `Pick<Date>`, from the axis it was made
 * along. An axis names its kind whether or not a reader has picked, so a pick never changes its reader's
 * types. A pick of marks has none here: its rows' columns are the author's to say.
 */
export function describePickType(data: PickData): string | undefined {
  if (data.kind === 'xy') {
    return `${VIEW_MODULE}.PickXY<${describeAxisValueType(data.x)}, ${describeAxisValueType(data.y)}>`;
  }
  return data.kind === 'axis' ? `${VIEW_MODULE}.Pick<${describeAxisValueType(data)}>` : undefined;
}

export function revivePickData(data: PickData) {
  if (data.kind === 'axis') {
    return computeAxisPick(data.axis, data.part);
  }
  if (data.kind === 'point') {
    const value = computePointValue(data);
    pickData.set(value, data);
    return value;
  }
  if (data.kind === 'points') {
    const value = computePointsValue(data.rows);
    pickData.set(value, data);
    return value;
  }
  const x = computeAxisPick(data.x.axis, data.x.part);
  const y = computeAxisPick(data.y.axis, data.y.part);
  const value: PickXY = {
    isPicked: x.isPicked || y.isPicked,
    x,
    y,
    contains: (a, b) => x.contains(a) && y.contains(b)
  };
  pickData.set(value, data);
  return value;
}

type PreflightState = {budget: {remaining: number}; active: WeakSet<object>};
type PreflightShape = 'record' | 'point' | 'bins' | 'array' | 'pair' | 'points' | 'scalar';

function parseHasDataProperties(value: unknown, shape: PreflightShape, state: PreflightState): boolean {
  if (shape === 'scalar') {
    return value === null || (typeof value !== 'object' && typeof value !== 'function');
  }
  if (value === undefined && shape === 'record') {
    return true;
  }
  return checkPickContainer(value, shape, state);
}

function checkPickContainer(value: unknown, shape: PreflightShape, state: PreflightState): boolean {
  if (value === null || typeof value !== 'object' || state.active.has(value)) {
    return false;
  }
  const isArray = shape === 'array' || shape === 'pair' || shape === 'points';
  if (isArray !== Array.isArray(value)) {
    return false;
  }
  state.active.add(value);
  const valid = isArray ? checkPickArray(value as unknown[], shape, state) : checkPickRecord(value, state);
  state.active.delete(value);
  return valid;
}

function checkPickArray(array: unknown[], shape: PreflightShape, state: PreflightState): boolean {
  if (array.length > FIGURE_CAPS['vega-lite'].length || (shape === 'pair' && array.length !== 2)) {
    return false;
  }
  if (!chargeWork(state.budget, array.length)) {
    return false;
  }
  const entryShape = shape === 'points' ? 'point' : 'scalar';
  for (let index = 0; index < array.length; index++) {
    if (!checkPickArrayEntry(array, index, entryShape, state)) {
      return false;
    }
  }
  return true;
}

function checkPickArrayEntry(
  array: unknown[],
  index: number,
  shape: 'point' | 'scalar',
  state: PreflightState
): boolean {
  const entry = Object.getOwnPropertyDescriptor(array, index);
  return entry !== undefined && 'value' in entry && parseHasDataProperties(entry.value, shape, state);
}

function checkPickRecord(value: object, state: PreflightState): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length > 7 || !chargeWork(state.budget, keys.length)) {
    return false;
  }
  for (const key of keys) {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (entry === undefined || !('value' in entry) || !checkPickField(key, entry.value, state)) {
      return false;
    }
  }
  return true;
}

const PICK_FIELD_SHAPES: Readonly<Record<string, PreflightShape>> = {
  extent: 'pair',
  range: 'pair',
  categories: 'array',
  colors: 'array',
  edges: 'array',
  points: 'points',
  point: 'point',
  bins: 'bins',
  kind: 'scalar',
  channel: 'scalar',
  title: 'scalar',
  isDays: 'scalar',
  isOrdered: 'scalar',
  closed: 'scalar',
  open: 'scalar',
  series: 'scalar',
  index: 'scalar'
};

function checkPickField(key: string, value: unknown, state: PreflightState): boolean {
  const shape = Object.hasOwn(PICK_FIELD_SHAPES, key) ? PICK_FIELD_SHAPES[key] : undefined;
  return shape !== undefined && parseHasDataProperties(value, shape, state);
}
function computeAxisPick(axis: ChartPickAxis | undefined, part: ChartPickPart): Pick {
  const value = makeAxisPick(axis, part);
  pickData.set(value, {kind: 'axis', axis, part});
  return value;
}

function makeAxisPick(axis: ChartPickAxis | undefined, part: ChartPickPart): Pick {
  const contains = (value: unknown): boolean => checkPartContains(part, value);
  // Picked marks are read as rows, by a point's or points' own pick, so they have no range here.
  if (axis?.kind === 'points' || axis?.kind === 'point') {
    return {
      isPicked: part.kind === 'points' && part.points.length > 0,
      range: undefined,
      categories: undefined,
      contains
    };
  }
  if (axis?.kind === 'category') {
    return {
      isPicked: part.kind !== 'all',
      range: undefined,
      categories: part.kind === 'categories' ? part.categories : axis.categories,
      contains
    };
  }
  return makeRangePick(axis, part, contains);
}

function makeRangePick(
  axis: Extract<ChartPickAxis, {kind: 'number' | 'time'}> | undefined,
  part: ChartPickPart,
  contains: (value: unknown) => boolean
): Pick {
  const range = part.kind === 'range' ? part.range : axis?.extent;
  return {
    isPicked: part.kind !== 'all',
    range: range === undefined ? undefined : [toAxisValue(axis, range[0]), toAxisValue(axis, range[1])],
    categories: undefined,
    contains
  };
}

/** A number on an axis as the data hold it: a `Date` on a time axis. */
function toAxisValue(axis: ChartPickAxis | undefined, at: number): unknown {
  if (axis?.kind !== 'time') {
    return at;
  }
  const date = new Date(at);
  return axis.isDays ? markCalendarDate(date) : date;
}

function checkPickPayloadDates(value: unknown, state: PayloadPreflight): boolean {
  if (value === null || typeof value !== 'object' || state.seen.has(value)) {
    return true;
  }
  if (!chargeWork(state.budget, 1)) {
    return false;
  }
  state.seen.add(value);
  if (value instanceof Date) {
    assertCalendarTime(Date.prototype.getTime.call(value));
    return true;
  }
  if (checkIsReaderFileLeaf(value)) {
    return true;
  }
  return checkPickPayloadMembers(value, state);
}

function checkPickPayloadMembers(value: object, state: PayloadPreflight): boolean {
  if (value instanceof Map) {
    return checkPickMapDates(value, state);
  }
  if (value instanceof Set) {
    return checkPickSetDates(value, state);
  }
  const keys = Object.keys(value);
  if (!chargeWork(state.budget, keys.length)) {
    return false;
  }
  return keys.every(key => {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    return entry !== undefined && 'value' in entry && checkPickPayloadDates(entry.value, state);
  });
}

function checkPickMapDates(value: ReadonlyMap<unknown, unknown>, state: PayloadPreflight): boolean {
  for (const [key, member] of Map.prototype.entries.call(value)) {
    if (
      !chargeWork(state.budget, 1) ||
      !checkPickPayloadDates(key, state) ||
      !checkPickPayloadDates(member, state)
    ) {
      return false;
    }
  }
  return true;
}

function checkPickSetDates(value: ReadonlySet<unknown>, state: PayloadPreflight): boolean {
  for (const member of Set.prototype.values.call(value)) {
    if (!chargeWork(state.budget, 1) || !checkPickPayloadDates(member, state)) {
      return false;
    }
  }
  return true;
}

function assertCalendarTime(value: number): void {
  const parsed = v.safeParse(chartPickTimeSchema, value);
  if (!parsed.success) {
    throw new RangeError(parsed.issues[0].message);
  }
}

/** The type of one value along an axis: its kind's, or its categories' own when it has them. */
function describeAxisValueType({axis, part}: AxisData): string {
  if (axis?.kind === 'time') {
    return 'Date';
  }
  if (axis?.kind === 'number' || part.kind === 'range') {
    return 'number';
  }
  const categories = axis?.kind === 'category' ? axis.categories : readPartCategories(part);
  return typeof categories[0] === 'number' ? 'number' : 'string';
}

function readPartCategories(part: ChartPickPart): readonly ChartCategory[] {
  return part.kind === 'categories' ? part.categories : [];
}
