import type {CellFace} from '#/sandbox/cellFace.ts';
import {captureSourceRows, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ChartPickBinding, ChartPickOptions} from '#/sandbox/chartSelection.ts';
import {computeChartDisplay, computeSvgDisplay} from '#/sandbox/figures.ts';
import {computed} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData, computeTableDisplay} from '#/sandbox/tables.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {readTableSelection} from '#/sandbox/tableSelection.ts';
import type {TableSelectBinding} from '#/sandbox/tableSelection.ts';
import {createViewApi} from '#/sandbox/viewApi.ts';
import type {ViewBinding, ViewScope} from '#/sandbox/viewApi.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {FrameTheme, LegendEntry} from '#/schemas/messages.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';
import {INK_NAMES} from '#/theme.ts';

/*
 * Types.
 */

export type ViewModuleParts = {
  readonly binding: ViewBinding | undefined;
  readonly scope: ViewScope;
  readonly onLegend: (entries: readonly LegendEntry[]) => void;
  readonly visible: Signal<boolean>;
  readonly theme: Signal<FrameTheme>;
  readonly reducedMotion: Signal<boolean>;
  readonly face: CellFace;
  readonly selectChart: (
    display: Extract<FigureValue, {readonly kind: 'vega-lite'}>,
    options: ChartPickOptions,
    source: Readonly<Record<string, unknown>>
  ) => ChartPickBinding;
  /** Binds a selecting table to the reader's picks for this cell. */
  readonly selectRows: (
    data: TableData,
    rows: readonly TableRow[],
    selection: TableSelection
  ) => TableSelectBinding;
};

/*
 * Constants.
 */

/** Declared now, but each throws until its display lands. */
const NOT_YET_NAMES = ['caption', 'readout'] as const;

const INKS = Object.freeze([...INK_NAMES]);

export function createViewModule(parts: ViewModuleParts): Readonly<Record<string, unknown>> {
  const api = createViewApi(parts.binding, parts.scope, parts.onLegend);
  const notYet = Object.fromEntries(
    NOT_YET_NAMES.map(name => [
      name,
      () => {
        throw new Error(`\`${name}\` from typerion:view isn't in this runtime yet.`);
      }
    ])
  );
  return {
    view: parts.binding?.element ?? createMissingView(),
    visible: readOnly(parts.visible),
    theme: readOnly(parts.theme),
    reducedMotion: readOnly(parts.reducedMotion),
    size: api.size,
    INKS,
    canvas: (draw: Parameters<typeof api.canvas>[0]) => {
      parts.face.claim('canvas', undefined);
      return api.canvas(draw);
    },
    legend: api.legend,
    chart: (spec: unknown, options?: unknown) => {
      checkIsChartSpec(spec);
      let selection: ReturnType<typeof readChartPickOptions> | undefined;
      if (options !== undefined) {
        selection = readChartPickOptions(options);
      }
      const source = spec as Readonly<Record<string, unknown>>;
      const rows = captureSourceRows(source);
      const pickSource = computePickSource(source, rows);
      const snapshot = snapshotChartRows(rows);
      const display = computeChartDisplay(computePickSource(source, snapshot));
      const capture = captureChartTable(readDisplayRows(display.specJson, snapshot, rows));
      if (capture.data !== undefined) {
        display.data = computeChartData(capture.data, selection);
      }
      if (capture.error !== undefined) {
        display.dataError = capture.error;
      }
      parts.face.claim('chart', display, capture.data);
      if (selection === undefined) {
        return undefined;
      }
      const binding = parts.selectChart(display, selection, pickSource);
      display.pick = binding.displayPick;
      parts.scope.addDisposer(binding.dispose);
      return binding.value;
    },
    svg: (markup: unknown) => parts.face.claim('SVG', computeSvgDisplay(markup)),
    table: (rows: unknown, options?: unknown) => {
      const {data, rows: checked} = computeTableData(rows);
      if (options === undefined) {
        parts.face.claim('table', computeTableDisplay(data, undefined), data);
        return undefined;
      }
      const selection = readTableSelection(options, data);
      // The face first, so a second face binds no picks.
      parts.face.claim('table', computeTableDisplay(data, selection), data);
      const binding = parts.selectRows(data, checked, selection);
      parts.scope.addDisposer(binding.dispose);
      return binding.value;
    },
    ...notYet
  };
}

/*
 * Helpers.
 */
/** @sideEffect Executes authored row getters and serializers. */
function snapshotChartRows(rows: readonly TableRow[] | undefined): readonly unknown[] | undefined {
  if (rows === undefined) {
    return undefined;
  }
  return rows.map((row, index) => snapshotChartRow(row, index));
}

/** @sideEffect Executes authored row getters and serializers. */
function snapshotChartRow(row: TableRow, index: number): unknown {
  const toJSON: unknown = Reflect.get(row, 'toJSON');
  if (typeof toJSON === 'function') {
    const value: unknown = Reflect.apply(toJSON, row, [String(index)]);
    return snapshotSerializedRow(value, 'suppress');
  }
  return snapshotSerializedRow(row, 'retain', toJSON);
}

/** @sideEffect Executes authored getters and wrapper serialization. */
function snapshotSerializedRow(
  value: unknown,
  toJSONMode: 'suppress' | 'retain',
  observedToJSON?: unknown
): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (
    value instanceof Number ||
    value instanceof String ||
    value instanceof Boolean ||
    value instanceof BigInt
  ) {
    // JSON unboxes returned wrappers without calling their `toJSON` again.
    const unboxed: unknown = JSON.parse(JSON.stringify({toJSON: () => value}));
    return unboxed;
  }
  if (Array.isArray(value)) {
    return Array.from(value);
  }
  const descriptors = captureRowDescriptors(value, toJSONMode, observedToJSON);
  return Object.create(null, descriptors) as TableRow;
}

/** @sideEffect Executes authored property getters. */
function captureRowDescriptors(
  value: object,
  toJSONMode: 'suppress' | 'retain',
  observedToJSON: unknown
): PropertyDescriptorMap {
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const serializer = descriptors.toJSON;
  if (toJSONMode === 'retain' && serializer !== undefined && !('value' in serializer)) {
    descriptors.toJSON = {
      value: observedToJSON,
      enumerable: serializer.enumerable,
      configurable: true,
      writable: true
    };
  }
  for (const [name, descriptor] of Object.entries(descriptors)) {
    if (!descriptor.enumerable) {
      continue;
    }
    if ('value' in descriptor) {
      descriptors[name] = {...descriptor, value: snapshotChartValue(descriptor.value)};
    } else {
      const captured = readSnapshotProperty(value, name, observedToJSON, toJSONMode);
      descriptors[name] = {
        value: snapshotChartValue(captured),
        enumerable: true,
        configurable: true,
        writable: true
      };
    }
  }
  if (toJSONMode === 'suppress') {
    suppressRowSerializer(descriptors);
  }
  return descriptors;
}

/** @sideEffect Mutates the captured descriptors. */
function suppressRowSerializer(descriptors: PropertyDescriptorMap): void {
  const descriptor = descriptors.toJSON;
  if (descriptor === undefined || ('value' in descriptor && typeof descriptor.value === 'function')) {
    descriptors.toJSON = {value: undefined, enumerable: false, configurable: true, writable: true};
  }
}

function snapshotChartValue(value: unknown): unknown {
  if (checkIsNativeDate(value)) {
    return new Date(Date.prototype.getTime.call(value));
  }
  return value;
}

function checkIsNativeDate(value: unknown): value is Date {
  return (
    value instanceof Date &&
    Object.getPrototypeOf(value) === Date.prototype &&
    !Object.hasOwn(value, 'toJSON')
  );
}

/** @sideEffect Executes authored property getters. */
function readSnapshotProperty(
  value: object,
  name: string,
  observedToJSON: unknown,
  toJSONMode: 'suppress' | 'retain'
): unknown {
  if (name === 'toJSON' && toJSONMode === 'retain') {
    return observedToJSON;
  }
  return Reflect.get(value, name);
}

function readDisplayRows(
  specJson: string,
  snapshot: readonly unknown[] | undefined,
  authored: readonly TableRow[] | undefined
): unknown {
  if (snapshot === undefined || authored === undefined) {
    return undefined;
  }
  const spec: unknown = JSON.parse(specJson);
  const rows = readSpecSource(spec);
  if (
    !Array.isArray(rows) ||
    rows.some(row => typeof row !== 'object' || row === null || Array.isArray(row))
  ) {
    return rows;
  }
  const restored = rows.map((row, index) => restoreSerializedRow(row, snapshot[index]));
  const columns = readTableColumns(authored);
  if (columns !== undefined) {
    return attachTableColumns(restored, columns);
  }
  return restored;
}

function readSpecSource(spec: unknown): unknown {
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    return undefined;
  }
  if (!('data' in spec) || typeof spec.data !== 'object' || spec.data === null) {
    return undefined;
  }
  return readSerializedSource(spec, spec.data);
}

function restoreSerializedRow(row: object, snapshot: unknown): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => [name, restoreSerializedValue(value, snapshot, name)])
  );
}

function restoreSerializedValue(value: unknown, snapshot: unknown, name: string): unknown {
  const original = readSnapshotValue(snapshot, name);
  if (
    checkIsNativeDate(original) &&
    Number.isFinite(original.getTime()) &&
    value === original.toISOString()
  ) {
    return new Date(original.getTime());
  }
  return value;
}

function readSerializedSource(spec: object, data: object): unknown {
  if ('values' in data && data.values !== null && data.values !== undefined) {
    return data.values;
  }
  if (!('name' in data) || typeof data.name !== 'string') {
    return undefined;
  }
  return readNamedDataset(spec, data.name);
}

function readNamedDataset(spec: object, name: string): unknown {
  if (
    'datasets' in spec &&
    typeof spec.datasets === 'object' &&
    spec.datasets !== null &&
    name in spec.datasets
  ) {
    return Reflect.get(spec.datasets, name);
  }
  return undefined;
}

function readSnapshotValue(row: unknown, name: string): unknown {
  if (typeof row !== 'object' || row === null) {
    return undefined;
  }
  return Object.getOwnPropertyDescriptor(row, name)?.value;
}

function captureChartTable(rows: unknown): {
  readonly data?: TableData;
  readonly error?: string;
} {
  if (rows === undefined) {
    return {};
  }
  try {
    return {data: computeTableData(rows).data};
  } catch (error) {
    if (
      error instanceof TypeError &&
      error.message === 'table takes an array of rows, each an object of column names to values.'
    ) {
      return {error: error.message};
    }
    if (
      error instanceof RangeError &&
      (error.message === `A table shows at most ${MAX_TABLE_COLUMNS} columns, and these rows have more.` ||
        error.message === `A table's column name holds at most ${MAX_TEXT_LENGTH} characters.`)
    ) {
      return {error: error.message};
    }
    throw error;
  }
}

function computeChartData(
  data: TableData,
  selection: ChartPickOptions | undefined
): NonNullable<Extract<FigureValue, {readonly kind: 'vega-lite'}>['data']> {
  const table = computeTableDisplay(data, undefined);
  const firstPage = {
    columns: table.columns,
    rows: table.rows,
    rowCount: table.rowCount,
    tableId: table.tableId
  };
  if (selection?.pick === 'point' || selection?.pick === 'points') {
    return {...firstPage, pagePoints: table.rows.map((_, index) => ({series: 0, index}))};
  }
  return firstPage;
}

function computePickSource(
  source: Readonly<Record<string, unknown>>,
  rows: readonly unknown[] | undefined
): Readonly<Record<string, unknown>> {
  if (rows === undefined) {
    return source;
  }
  const data = source.data as Readonly<Record<string, unknown>>;
  const values = Object.getOwnPropertyDescriptor(data, 'values');
  if (
    typeof data.name === 'string' &&
    (values === undefined || ('value' in values && (values.value === undefined || values.value === null)))
  ) {
    const datasets = source.datasets as Readonly<Record<string, unknown>>;
    return {...source, datasets: {...datasets, [data.name]: rows}};
  }
  return {...source, data: {...data, values: rows}};
}

/** What the page and the device say is theirs to set, so a cell reads it and never writes it. */
function readOnly<T>(source: Signal<T>): Signal<T> {
  return computed(() => source.get());
}

/**
 * @throws For an Observable Plot figure, which this runtime does not draw yet.
 */
function checkIsChartSpec(spec: unknown): void {
  // Known by its node type, since a figure made in a view's document is another realm's `Element`.
  if (typeof (spec as {readonly nodeType?: unknown} | undefined)?.nodeType === 'number') {
    throw new Error("`chart` of an Observable Plot figure isn't in this runtime yet.");
  }
}

/** Makes any use of a missing view say what's missing. */
function createMissingView(): HTMLElement {
  const refuse = (): never => {
    throw new Error('`view` needs a view. Only a cell with a view shell has one.');
  };
  return new Proxy({} as HTMLElement, {get: refuse, set: refuse, has: refuse});
}
