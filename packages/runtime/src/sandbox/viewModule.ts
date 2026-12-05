import {describeMissingHtmlView} from '@typerionlabs/format/cells';
import {isCalendarDate, markCalendarDate} from '@typerionlabs/format/temporal';

import type {CellFace} from '#/sandbox/cellFace.ts';
import {captureSourceRows, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ChartPickBinding, ChartPickOptions, ChartPickSource} from '#/sandbox/chartSelection.ts';
import {computeChartDisplay, computeSvgDisplay, normalizeChartSpec} from '#/sandbox/figures.ts';
import {checkIsPlotFigure, readPlotFigure, readPlotPick} from '#/sandbox/plotFigure.ts';
import type {PlotElement} from '#/sandbox/plotFigure.ts';
import {computed} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData, computeTableDisplay} from '#/sandbox/tables.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {readTableSelection} from '#/sandbox/tableSelection.ts';
import type {TableSelectBinding} from '#/sandbox/tableSelection.ts';
import {createViewApi} from '#/sandbox/viewApi.ts';
import type {ViewBinding, ViewPageText, ViewScope} from '#/sandbox/viewApi.ts';
import type {ChartPickAxis} from '#/schemas/chartPicks.ts';
import type {FigureValue, SvgPickMap} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import type {FrameTheme} from '#/schemas/messages.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';
import {CHART_FONT_STACK, INK_NAMES} from '#/theme.ts';

/*
 * Types.
 */

export type ViewModuleParts = {
  readonly binding: ViewBinding | undefined;
  readonly scope: ViewScope;
  readonly pageText: ViewPageText;
  readonly visible: Signal<boolean>;
  readonly theme: Signal<FrameTheme>;
  readonly reducedMotion: Signal<boolean>;
  readonly face: CellFace;
  /** Binds a chart to the reader's picks, kept across runs while `figureText` and `options` stay. */
  readonly selectChart: (
    figureText: string,
    options: ChartPickOptions,
    source: ChartPickSource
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

const INKS = Object.freeze([...INK_NAMES]);
const ISO_DAY_LENGTH = 10;

export function createViewModule(parts: ViewModuleParts): Readonly<Record<string, unknown>> {
  const api = createViewApi(parts.binding, parts.scope, parts.pageText);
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
    caption: api.caption,
    readout: api.readout,
    chart: (spec: unknown, options?: unknown) => {
      if (checkIsPlotFigure(spec)) {
        return chartPlotFigure(parts, spec, options);
      }
      let selection: ReturnType<typeof readChartPickOptions> | undefined;
      if (options !== undefined) {
        selection = readChartPickOptions(options);
      }
      const source = normalizeChartSpec(spec);
      const rows = captureSourceRows(source);
      const pickSource = computePickSource(source, rows);
      const snapshot = snapshotChartRows(rows);
      const display = computeChartDisplay(computePickSource(source, snapshot));
      claimChart(parts, display, readDisplayRows(display.specJson, snapshot, rows), selection);
      if (selection === undefined) {
        return undefined;
      }
      const binding = parts.selectChart(display.specJson, selection, {
        kind: 'spec',
        spec: pickSource,
        specJson: display.specJson
      });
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
    }
  };
}

/*
 * Helpers.
 */

/**
 * An Observable Plot figure as the cell's chart: its SVG with its marks for hover, its rows for "Show
 * data", and a pick along its own scales or of its marks, which another cell reads.
 * @sideEffect Mutates `figure`, claims the cell's face, and binds the pick for this run.
 * @throws For a pick a Plot figure can't take, or an axis the figure lacks.
 */
function chartPlotFigure(
  parts: ViewModuleParts,
  figure: PlotElement,
  options: unknown
): Signal<unknown> | undefined {
  const selection = readPlotPickOptions(options);
  const plotPick = readPlotPickParts(figure, selection);
  const plot = readPlotFigure(figure, CHART_FONT_STACK);
  const display: Extract<FigureValue, {readonly kind: 'svg'}> = {
    ...computeSvgDisplay(plot.markup),
    marks: plot.marks,
    marksError: plot.marksError
  };
  claimChart(parts, display, plot.rows, selection);
  if (selection === undefined) {
    return undefined;
  }
  const binding = parts.selectChart(plot.markup, selection, {
    kind: 'read',
    axes: plotPick?.axes,
    rows: plot.rows
  });
  display.pick = binding.displayPick;
  display.pickMap = plotPick?.map;
  parts.scope.addDisposer(binding.dispose);
  return binding.value;
}

/**
 * The chart's rows, as "Show data" lists them, or why they can't be listed.
 * @sideEffect Sets `display`'s data and claims the cell's face for it.
 */
function claimChart(
  parts: ViewModuleParts,
  display: FigureValue,
  rows: unknown,
  selection: ChartPickOptions | undefined
): void {
  const capture = captureChartTable(rows);
  if (capture.data !== undefined) {
    display.data = computeChartData(capture.data, selection);
  }
  if (capture.error !== undefined) {
    display.dataError = capture.error;
  }
  parts.face.claim('chart', display, capture.data);
}

/** @throws For a pick a Plot figure can't take: it picks along its axes, or several of its marks. */
function readPlotPickOptions(options: unknown): ChartPickOptions | undefined {
  if (options === undefined) {
    return undefined;
  }
  const selection = readChartPickOptions(options);
  if (selection.pick === 'point' || selection.pick === 'color') {
    throw new TypeError(
      "An Observable Plot figure picks along its axes, pick: 'x', 'y' or 'xy', or its marks, pick: 'points'."
    );
  }
  return selection;
}

/** A pick along the figure's axes: where its plot lies in its SVG, and each axis a reader picks along. */
function readPlotPickParts(
  figure: PlotElement,
  selection: ChartPickOptions | undefined
): {readonly map: SvgPickMap; readonly axes: readonly ChartPickAxis[]} | undefined {
  if (selection === undefined || selection.pick === 'points') {
    return undefined;
  }
  const channels = selection.pick === 'xy' ? (['x', 'y'] as const) : [selection.pick];
  return readPlotPick(
    figure,
    channels.filter(channel => channel === 'x' || channel === 'y')
  );
}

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
    const date = new Date(Date.prototype.getTime.call(value));
    return isCalendarDate(value) ? markCalendarDate(date) : date;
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
  if (!checkIsNativeDate(original) || !Number.isFinite(original.getTime())) {
    return value;
  }
  const iso = original.toISOString();
  const serialized = isCalendarDate(original) ? iso.slice(0, ISO_DAY_LENGTH) : iso;
  if (value === serialized) {
    return snapshotChartValue(original);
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

/** Makes any use of a missing view say what's missing. */
function createMissingView(): HTMLElement {
  const refuse = (): never => {
    throw new Error(describeMissingHtmlView('view'));
  };
  return new Proxy({} as HTMLElement, {get: refuse, set: refuse, has: refuse});
}
