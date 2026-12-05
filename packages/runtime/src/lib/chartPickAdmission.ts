import type {ChartPoint} from '#/schemas/chartPicks.ts';
import {FIGURE_CAPS, MAX_CONTROLS, MEBIBYTE} from '#/schemas/limits.ts';

/*
 * Types.
 */

export type PickMetadataShape =
  | 'axes'
  | 'parts'
  | 'points'
  | 'projection'
  | 'page'
  | 'value'
  | 'display'
  | 'controls'
  | 'snapshots'
  | 'svgMap'
  | 'nativeControls'
  | 'message';
type Budget = {remaining: number; spent: number};
type Node =
  | 'axis'
  | 'part'
  | 'point'
  | 'projection'
  | 'page'
  | 'chartData'
  | 'bins'
  | 'value'
  | 'display'
  | 'control'
  | 'snapshot'
  | 'svgMap'
  | 'svgAxis'
  | 'plotBox'
  | 'svgLegend'
  | 'svgBand'
  | 'nativeCall'
  | 'nativeOptions'
  | 'nativeSource'
  | 'nativeTrace';

/*
 * Constants.
 */

const PICK_MESSAGES: Readonly<Record<string, true>> = {
  'chart-pick': true,
  'show-pick': true,
  'recorded-legend-pick': true,
  'show-legend-pick': true
};
const DISPLAY_BINDINGS = ['pick', 'legendPick'] as const;

const MESSAGE_BUDGET = FIGURE_CAPS['vega-lite'].length;
const MIN_POINT_LENGTH = 22;
const WINDOW_BUDGET = 16 * MEBIBYTE;
const WINDOW_MS = 1000;
const ACCESSOR = Symbol('accessor');
const FIELDS: Record<Node, readonly string[]> = {
  axis: ['kind', 'channel', 'title', 'extent', 'bins', 'isDays', 'categories', 'isOrdered', 'colors'],
  part: ['kind', 'range', 'open', 'categories', 'point', 'points'],
  point: ['series', 'index'],
  projection: ['tableId', 'controlId', 'bindingId', 'only'],
  page: ['pagePoints', 'rowPoints'],
  chartData: ['pagePoints'],
  bins: ['edges', 'closed'],
  value: ['bindingId', 'pick'],
  display: ['controlId', 'bindingId', 'channels', 'axes'],
  control: ['kind', 'id', 'label', 'axes', 'value', 'bindingId', 'rowCount'],
  snapshot: ['kind', 'id', 'label', 'exportName', 'value'],
  svgMap: ['box', 'x', 'y', 'panels', 'legend'],
  svgAxis: ['kind', 'domain', 'range', 'scale', 'bins', 'bands'],
  plotBox: ['left', 'top', 'width', 'height'],
  svgLegend: ['categories', 'colors', 'extent'],
  svgBand: ['category', 'start', 'end'],
  nativeCall: ['kind', 'id', 'options', 'source'],
  nativeOptions: ['pick', 'label'],
  nativeSource: ['kind', 'traces', 'axes'],
  nativeTrace: ['rowCount', 'xField']
};

const SCALAR_ARRAY_FIELDS = new Set(['range', 'extent', 'categories', 'colors', 'edges', 'channels']);
const POINT_ARRAY_FIELDS = new Set(['points', 'only', 'pagePoints', 'rowPoints']);
const SVG_NODES: Partial<Record<Node, true>> = {
  svgMap: true,
  svgAxis: true,
  plotBox: true,
  svgLegend: true,
  svgBand: true
};
const SHORT_ESCAPES = new Set([34, 92, 8, 9, 10, 12, 13]);

const windowBudget: {started: number | undefined; spent: number} = {started: undefined, spent: 0};

/** Bounds chart metadata before a schema traverses it. This does not replace schema validation. */
export function checkPickMetadataBudget(value: unknown, shape: PickMetadataShape): boolean {
  const budget = {remaining: MESSAGE_BUDGET, spent: 0};
  return inspect(value, shape, budget);
}

/** The complete source-point projection, or `undefined` when its page metadata exceeds the existing cap. */
export function computeTablePoints(
  rows: readonly number[],
  pagePoints: readonly ChartPoint[]
): readonly ChartPoint[] | undefined {
  const budget = {remaining: MESSAGE_BUDGET, spent: 0};
  const points: ChartPoint[] = [];
  if (!object({pagePoints, rowPoints: points}, 'page', budget)) {
    return undefined;
  }
  if (rows.length > 0 && rows.length * MIN_POINT_LENGTH + rows.length - 1 > budget.remaining) {
    return undefined;
  }
  for (const index of rows) {
    const point = {series: 0, index};
    if ((points.length > 0 && !charge(budget, 1)) || !object(point, 'point', budget)) {
      return undefined;
    }
    points.push(point);
  }
  return points;
}

/**
 * Shares a weighted window across all message listeners in this realm.
 * @sideEffect Charges the shared admission window.
 */
export function admitPickMessage(value: unknown): boolean {
  const now = Date.now();
  if (
    windowBudget.started === undefined ||
    now < windowBudget.started ||
    now - windowBudget.started >= WINDOW_MS
  ) {
    windowBudget.started = now;
    windowBudget.spent = 0;
  }
  const available = WINDOW_BUDGET - windowBudget.spent;
  const budget = {remaining: Math.min(MESSAGE_BUDGET, available), spent: 0};
  const accepted = inspect(value, 'message', budget);
  windowBudget.spent += budget.spent;
  return accepted;
}

/*
 * Helpers.
 */

/** @sideEffect Charges `budget`. */
function charge(budget: Budget, amount: number): boolean {
  const spent = Math.min(budget.remaining, amount);
  budget.remaining -= spent;
  budget.spent += spent;
  return spent === amount;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor === undefined) {
    return undefined;
  }
  if (!('value' in descriptor)) {
    return ACCESSOR;
  }
  return descriptor.value;
}

/** @sideEffect Charges `budget`. */
function text(value: string, budget: Budget): boolean {
  if (!charge(budget, value.length + 2)) {
    return false;
  }
  // Account for JSON escapes without allocating an encoded copy.
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const extra = escapeCost(value, i, code);
    if (extra > 0 && !charge(budget, extra)) {
      return false;
    }
    if (code >= 0xd800 && code <= 0xdbff && extra === 0) {
      i += 1;
    }
  }
  return true;
}

/** Returns the additional JSON-encoded length for one code unit. */
function escapeCost(value: string, index: number, code: number): number {
  if (SHORT_ESCAPES.has(code)) {
    return 1;
  }
  if (code < 32 || (code >= 0xd800 && code <= 0xdfff && !checkIsSurrogatePair(value, index))) {
    return 5;
  }
  return 0;
}

function checkIsSurrogatePair(value: string, index: number): boolean {
  const code = value.charCodeAt(index);
  if (code >= 0xd800 && code <= 0xdbff) {
    const next = value.charCodeAt(index + 1);
    return next >= 0xdc00 && next <= 0xdfff;
  }
  return false;
}

/** @sideEffect Charges `budget`. */
function scalar(value: unknown, budget: Budget): boolean {
  if (value === undefined) {
    return true;
  }
  if (typeof value === 'string') {
    return text(value, budget);
  }
  if (typeof value === 'number') {
    return charge(budget, String(value).length);
  }
  if (typeof value === 'boolean') {
    const length = value ? 4 : 5;
    return charge(budget, length);
  }
  if (value === null) {
    return charge(budget, 4);
  }
  return false;
}

/** @sideEffect Charges `budget`. */
function array(value: unknown, item: Node | 'scalar', minimum: number, budget: Budget): boolean {
  if (value === undefined) {
    return true;
  }
  if (!Array.isArray(value) || !charge(budget, 2)) {
    return false;
  }
  const length = value.length;
  // Refuse impossible lengths before touching any element, including sparse arrays.
  if (length > 0 && length * minimum + length - 1 > budget.remaining) {
    return false;
  }
  return arrayEntries(value, item, length, budget);
}

/** @sideEffect Charges `budget`. */
function arrayEntries(value: unknown[], item: Node | 'scalar', length: number, budget: Budget): boolean {
  for (let i = 0; i < length; i += 1) {
    if (i > 0 && !charge(budget, 1)) {
      return false;
    }
    const entry = field(value, String(i));
    if (entry === ACCESSOR || entry === undefined || !arrayEntry(entry, item, budget)) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function arrayEntry(value: unknown, item: Node | 'scalar', budget: Budget): boolean {
  if (item === 'scalar') {
    return scalar(value, budget);
  }
  return object(value, item, budget);
}

/** @sideEffect Charges `budget`. */
function object(value: unknown, node: Node, budget: Budget): boolean {
  if (value === undefined) {
    return true;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !charge(budget, 2)) {
    return false;
  }
  return objectFields(value, node, budget);
}

/** @sideEffect Charges `budget`. */
function objectFields(value: object, node: Node, budget: Budget): boolean {
  let count = 0;
  for (const key of FIELDS[node]) {
    const entry = field(value, key);
    if (entry === ACCESSOR) {
      return false;
    }
    if (entry === undefined) {
      continue;
    }
    const separatorLength = count > 0 ? 1 : 0;
    if (!charge(budget, key.length + 3 + separatorLength)) {
      return false;
    }
    count += 1;
    if (!property(entry, node, key, budget)) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function property(value: unknown, node: Node, key: string, budget: Budget): boolean {
  if (
    node === 'nativeCall' ||
    node === 'nativeOptions' ||
    node === 'nativeSource' ||
    node === 'nativeTrace'
  ) {
    return nativeProperty(value, key, budget);
  }
  return pickProperty(value, node, key, budget);
}

/** @sideEffect Charges `budget`. */
function nativeProperty(value: unknown, key: string, budget: Budget): boolean {
  if (key === 'options') {
    return object(value, 'nativeOptions', budget);
  }
  if (key === 'source') {
    return object(value, 'nativeSource', budget);
  }
  if (key === 'traces') {
    return array(value, 'nativeTrace', 2, budget);
  }
  if (key === 'axes') {
    return array(value, 'axis', 2, budget);
  }
  return scalar(value, budget);
}

/** @sideEffect Charges `budget`. */
function pickProperty(value: unknown, node: Node, key: string, budget: Budget): boolean {
  if (SVG_NODES[node] === true) {
    return svgProperty(value, node, key, budget);
  }
  if (key === 'axes') {
    return array(value, 'axis', 2, budget);
  }
  if (key === 'pick') {
    return array(value, 'part', 2, budget);
  }
  if (key === 'value') {
    return valueProperty(value, node, budget);
  }
  if (key === 'point') {
    return object(value, 'point', budget);
  }
  if (POINT_ARRAY_FIELDS.has(key)) {
    return array(value, 'point', MIN_POINT_LENGTH, budget);
  }
  if (key === 'bins') {
    return object(value, 'bins', budget);
  }
  if (SCALAR_ARRAY_FIELDS.has(key)) {
    return array(value, 'scalar', 1, budget);
  }
  return scalar(value, budget);
}

/** @sideEffect Charges `budget` in the SVG field's own context. */
function svgProperty(value: unknown, node: Node, key: string, budget: Budget): boolean {
  if (node === 'svgMap') {
    return svgMapProperty(value, key, budget);
  }
  if (node === 'svgAxis') {
    return svgAxisProperty(value, key, budget);
  }
  if (node === 'svgLegend' && key !== 'extent') {
    return array(value, 'scalar', 1, budget);
  }
  return scalar(value, budget);
}

/** @sideEffect Charges `budget` for the map's plots, axes and legend. */
function svgMapProperty(value: unknown, key: string, budget: Budget): boolean {
  switch (key) {
    case 'box':
      return object(value, 'plotBox', budget);
    case 'x':
    case 'y':
      return object(value, 'svgAxis', budget);
    case 'panels':
      return array(value, 'plotBox', 2, budget);
    case 'legend':
      return object(value, 'svgLegend', budget);
    default:
      return false;
  }
}

/** @sideEffect Charges `budget` for the axis's actual map fields. */
function svgAxisProperty(value: unknown, key: string, budget: Budget): boolean {
  if (key === 'bins') {
    return object(value, 'bins', budget);
  }
  if (key === 'bands') {
    return array(value, 'svgBand', 2, budget);
  }
  if (key === 'domain' || key === 'range') {
    return array(value, 'scalar', 1, budget);
  }
  return scalar(value, budget);
}

/** @sideEffect Charges `budget`. */
function valueProperty(value: unknown, node: Node, budget: Budget): boolean {
  if (node === 'control') {
    return array(value, 'part', 2, budget);
  }
  if (node === 'snapshot') {
    return object(value, 'value', budget);
  }
  return scalar(value, budget);
}

/** @sideEffect Charges `budget`. */
function controls(
  value: unknown,
  budget: Budget,
  mode: 'descriptors' | 'snapshots' = 'descriptors'
): boolean {
  const isSnapshot = mode === 'snapshots';
  const node = isSnapshot ? 'snapshot' : 'control';
  if (value === undefined) {
    return true;
  }
  if (!Array.isArray(value) || value.length > MAX_CONTROLS) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    if (!controlEntry(field(value, String(i)), node, isSnapshot, budget)) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function controlEntry(entry: unknown, node: Node, isSnapshot: boolean, budget: Budget): boolean {
  const kind = field(entry, 'kind');
  if (entry === ACCESSOR || kind === ACCESSOR) {
    return false;
  }
  if (isSnapshot) {
    return snapshotEntry(entry, kind, budget);
  }
  if (kind === 'chartPick') {
    return charge(budget, 3) && object(entry, node, budget);
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function snapshotEntry(entry: unknown, kind: unknown, budget: Budget): boolean {
  const snapshotValue = field(entry, 'value');
  if (snapshotValue === ACCESSOR) {
    return false;
  }
  const pick = field(snapshotValue, 'pick');
  if (pick === ACCESSOR) {
    return false;
  }
  if (kind === 'chartPick' || pick !== undefined) {
    return charge(budget, 3) && object(entry, 'snapshot', budget);
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function message(value: unknown, budget: Budget): boolean {
  const event = field(value, 'event');
  if (event === ACCESSOR) {
    return false;
  }
  if (event !== undefined && !messageBody(event, budget)) {
    return false;
  }
  return messageBody(value, budget);
}

/** @sideEffect Charges `budget`. */
function messageBody(value: unknown, budget: Budget): boolean {
  const type = field(value, 'type');
  const descriptors = field(value, 'controls');
  const snapshots = field(value, 'controlState');
  const display = field(value, 'display');
  if (type === ACCESSOR || descriptors === ACCESSOR || snapshots === ACCESSOR || display === ACCESSOR) {
    return false;
  }
  if (!controls(descriptors, budget) || !controls(snapshots, budget, 'snapshots')) {
    return false;
  }
  if (!displayPick(display, budget)) {
    return false;
  }
  return messageValue(value, type, budget);
}

/** @sideEffect Charges `budget`. */
function messageValue(value: unknown, type: unknown, budget: Budget): boolean {
  if (typeof type === 'string' && Object.hasOwn(PICK_MESSAGES, type)) {
    return pickMessageValue(value, budget);
  }
  if (type === 'set-control' || type === 'control-changed') {
    return controlMessageValue(value, budget);
  }
  if (type === 'query-table') {
    return queryTableMessageValue(value, budget);
  }
  if (type === 'table-page') {
    const page = field(value, 'page');
    return page !== ACCESSOR && object(page, 'page', budget);
  }
  return true;
}

/** @sideEffect Charges `budget`. */
function queryTableMessageValue(value: unknown, budget: Budget): boolean {
  const query = field(value, 'query');
  const projection = field(query, 'pointProjection');
  return query !== ACCESSOR && projection !== ACCESSOR && object(projection, 'projection', budget);
}

/** @sideEffect Charges `budget`. */
function displayPick(display: unknown, budget: Budget): boolean {
  if (display === undefined) {
    return true;
  }
  const bindings = DISPLAY_BINDINGS.every(key => {
    const binding = field(display, key);
    return binding !== ACCESSOR && (binding === undefined || object(binding, 'display', budget));
  });
  const data = field(display, 'data');
  const map = field(display, 'pickMap');
  return (
    bindings &&
    data !== ACCESSOR &&
    map !== ACCESSOR &&
    object(data, 'chartData', budget) &&
    object(map, 'svgMap', budget)
  );
}

/** @sideEffect Charges `budget`. */
function pickMessageValue(value: unknown, budget: Budget): boolean {
  if (!object(value, 'value', budget)) {
    return false;
  }
  const revision = field(value, 'revision');
  return revision !== ACCESSOR && scalar(revision, budget);
}

/** @sideEffect Charges `budget`. */
function controlMessageValue(value: unknown, budget: Budget): boolean {
  const controlValue = field(value, 'value');
  if (controlValue === ACCESSOR) {
    return false;
  }
  const pick = field(controlValue, 'pick');
  return pick !== ACCESSOR && (pick === undefined || object(controlValue, 'value', budget));
}

/** @sideEffect Charges `budget`. */
function inspect(value: unknown, shape: PickMetadataShape, budget: Budget): boolean {
  try {
    switch (shape) {
      case 'axes':
      case 'parts':
      case 'points':
        return inspectArray(value, shape, budget);
      case 'controls':
        return controls(value, budget);
      case 'snapshots':
        return controls(value, budget, 'snapshots');
      case 'nativeControls':
        return array(value, 'nativeCall', 2, budget);
      case 'message':
        return message(value, budget);
      default:
        return object(value, shape, budget);
    }
  } catch {
    return false;
  }
}

/** @sideEffect Charges `budget`. */
function inspectArray(value: unknown, shape: 'axes' | 'parts' | 'points', budget: Budget): boolean {
  if (shape === 'axes') {
    return array(value, 'axis', 2, budget);
  }
  if (shape === 'parts') {
    return array(value, 'part', 2, budget);
  }
  return array(value, 'point', MIN_POINT_LENGTH, budget);
}
