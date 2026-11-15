import type {ResultColumn} from '@typerionlabs/format';
import * as v from 'valibot';

import type {ChartPickSource} from '#/sandbox/chartSelection.ts';
import {createPlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import type {PlotlyPointIdentity} from '#/sandbox/display/plotlyPointIdentity.ts';
import {readSpecRows} from '#/sandbox/display/specRows.ts';
import {parseSpec} from '#/sandbox/display/vegaDisplay.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData} from '#/sandbox/tables.ts';
import type {NativeTable} from '#/sandbox/workerLane.ts';
import {nativeValueControlsSchema} from '#/schemas/controls.ts';
import type {NativeValueControl} from '#/schemas/controls.ts';
import {figureValueSchema} from '#/schemas/displays.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import type {TableData} from '#/schemas/tables.ts';

/*
 * Types.
 */

type NativeChartCall = NativeChart['call'];
type PlotlySource = Extract<NativeChartCall['source'], {readonly kind: 'plotly'}>;
type PointIdentity = PlotlyPointIdentity;
type Row = Readonly<Record<string, unknown>>;

/** Host-only captured data. Its source callbacks never enter a Worker reply. */
export type NativeChart = {
  readonly call: Extract<NativeValueControl, {readonly source: unknown}>;
  readonly display: FigureValue;
  readonly table: NativeTable;
  readonly data: TableData;
  readonly columns: readonly ResultColumn[];
  readonly source: ChartPickSource;
};

/*
 * Schemas.
 */

const rawChartSchema = v.strictObject({
  pick: v.unknown(),
  label: v.optional(v.unknown()),
  figure: figureValueSchema,
  rows: v.unknown(),
  source: v.unknown()
});

/** Validates the transient native callback without copying its rows into the control call. */
export function prepareNativeChart(id: number, options: Readonly<Record<string, unknown>>): NativeChart {
  const raw = v.safeParse(rawChartSchema, options);
  if (!raw.success || !Array.isArray(raw.output.rows)) {
    throw new TypeError('A native chart pick needs its figure, complete rows and source metadata.');
  }
  const {pick, label, figure, rows, source} = raw.output;
  const parsed = v.safeParse(nativeValueControlsSchema, [
    {kind: 'chartPick', id, options: {pick, label}, source}
  ]);
  const call = parsed.success ? parsed.output[0] : undefined;
  if (call?.kind !== 'chartPick' || !('source' in call)) {
    throw new TypeError(
      'A native chart pick needs valid options and source metadata within the existing caps.'
    );
  }
  return readNativeChart(call, figure, {rows});
}

/** Captures a validated reply's figure and complete backing before replay admits any binding. */
export function readNativeChart(
  call: NativeChart['call'],
  display: FigureValue | undefined,
  table: NativeTable | undefined
): NativeChart {
  if (display === undefined || table === undefined || table.selection !== undefined) {
    throw new TypeError('A native chart pick needs one figure with complete backing and no table selection.');
  }
  if (display.pick !== undefined || display.data !== undefined || display.dataError !== undefined) {
    throw new TypeError('The runtime owns a native chart pick and its displayed backing.');
  }
  const identity = validateNativeFigure(call, display, table.rows.length);
  const {data, capturedRows: rows} = computeTableData(table.rows);
  const columns = readTableColumns(rows) ?? [];
  return {
    call,
    display,
    table: {rows},
    data,
    columns,
    source: createReadSource(call, rows, columns, identity)
  };
}

/*
 * Helpers.
 */

function validateNativeFigure(
  call: NativeChartCall,
  display: FigureValue,
  rowCount: number
): PointIdentity | undefined {
  if (display.kind === 'plotly' && call.source.kind === 'plotly') {
    return validatePlotlySource(call.source, display.figureJson, rowCount);
  }
  if (call.source.kind !== 'plotly' && display.kind === call.source.kind) {
    validateProjectedSource(call.source.rowCount, rowCount, display);
    return undefined;
  }
  throw new TypeError('A native chart pick source must match its figure family.');
}

function validateProjectedSource(
  sourceCount: number,
  rowCount: number,
  display: Extract<FigureValue, {readonly kind: 'svg' | 'vega-lite'}>
): void {
  const projectedCount =
    display.kind === 'svg' ? display.marks?.length : readSpecRows(parseSpec(display.specJson))?.length;
  if (projectedCount !== rowCount || sourceCount !== rowCount) {
    throw new TypeError('A native pick needs one projected mark per complete backing row.');
  }
}

function validatePlotlySource(source: PlotlySource, figureJson: string, rowCount: number): PointIdentity {
  const identity = createPlotlyPointIdentity(readPlotlyTraces(figureJson));
  if (identity.rowCount !== rowCount || identity.traceCount !== source.traces.length) {
    throw new TypeError('A Plotly pick needs one complete backing row per original trace input.');
  }
  for (const [index, trace] of source.traces.entries()) {
    if (trace.rowCount !== identity.readTraceCount(index)) {
      throw new TypeError('Plotly pick metadata must retain the actual original trace row counts.');
    }
  }
  return identity;
}

function readPlotlyTraces(figureJson: string): readonly unknown[] {
  const parsed: unknown = JSON.parse(figureJson);
  if (typeof parsed !== 'object' || parsed === null || !('data' in parsed) || !Array.isArray(parsed.data)) {
    throw new TypeError('A Plotly point pick needs a figure with its original data traces.');
  }
  return parsed.data;
}

function createReadSource(
  call: NativeChartCall,
  rows: readonly Row[],
  columns: readonly ResultColumn[],
  identity: PointIdentity | undefined
): ChartPickSource {
  const source = call.source;
  if (source.kind !== 'plotly') {
    if (!rows.every(row => Object.hasOwn(row, source.xField))) {
      throw new TypeError("A native pick's x field must name a backing column.");
    }
    return {
      kind: 'read',
      axes: [],
      rows,
      readPointX: row => row[source.xField]
    };
  }
  if (identity === undefined) {
    throw new TypeError('A Plotly pick needs its original point identity.');
  }
  if (!validatePointFields(source, rows)) {
    return {kind: 'read', axes: [], rows};
  }
  const kinds = new Map<string, ResultColumn['type']>();
  for (const column of columns) {
    kinds.set(column.name, column.type);
  }
  return {
    kind: 'read',
    axes: [],
    rows,
    readPointX: (row, index) => readPointX(row, index, source, identity, kinds)
  };
}

function validatePointFields(source: PlotlySource, rows: readonly Row[]): boolean {
  let first = 0;
  let hasX = false;
  for (const [series, trace] of source.traces.entries()) {
    const end = first + trace.rowCount;
    if (trace.xField !== undefined) {
      hasX = true;
      if (trace.rowCount > 0 && !checkHasTraceField(rows, first, end, trace.xField)) {
        throw new TypeError(`Plotly trace ${series}'s x field is absent from its original rows.`);
      }
    }
    first = end;
  }
  return hasX;
}

function checkHasTraceField(rows: readonly Row[], first: number, end: number, field: string): boolean {
  for (let index = first; index < end; index += 1) {
    const row = rows[index];
    if (row !== undefined && Object.hasOwn(row, field)) {
      return true;
    }
  }
  return false;
}

function readPointX(
  row: Row,
  index: number,
  source: PlotlySource,
  identity: PointIdentity,
  kinds: ReadonlyMap<string, ResultColumn['type']>
): unknown {
  const point = identity.toNative({series: 0, index});
  const field = point === undefined ? undefined : source.traces[point.series]?.xField;
  if (field === undefined) {
    return undefined;
  }
  const value = row[field];
  if (kinds.get(field) !== 'date') {
    return value;
  }
  return readDateX(value);
}

function readDateX(value: unknown): unknown {
  if (value === undefined || value === null || value instanceof Date) {
    return value;
  }
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(time)) {
    throw new TypeError('The native chart has an invalid date in its point source.');
  }
  return new Date(time);
}
