/*
 * What webR gives back from a cell's run, read into the lane's terms.
 */

import type {SharedName} from '@typerionlabs/format';
import * as v from 'valibot';

import {readSpecRows} from '#/sandbox/display/specRows.ts';
import {computeChartDisplay, describeOversizedFigure, normalizeChartSpec} from '#/sandbox/figures.ts';
import {computeRSharedType, readMembers, readRValue} from '#/sandbox/r/rValues.ts';
import type {RFileReturnContext, RJsNode, RPickCache} from '#/sandbox/r/rValues.ts';
import {restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import type {LaneLogEntry, NativeTable} from '#/sandbox/workerLane.ts';
import {nativeFileControlsSchema, nativeValueControlsSchema} from '#/schemas/controls.ts';
import type {NativeFileControl, NativeValueControl} from '#/schemas/controls.ts';
import {figureValueSchema} from '#/schemas/displays.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {missingPackageSchema} from '#/schemas/messages.ts';
import type {MissingPackage} from '#/schemas/messages.ts';
import {tableDisplaySchema} from '#/schemas/tables.ts';

/*
 * Types.
 */

/** One piece of what a run printed, as webR's `captureR` gives it. */
export type RPrinted = {readonly type: string; readonly data: unknown};

/*
 * Constants.
 */

/** A warning's line begins so, which tells it from a message, since R writes both to standard error. */
const WARNING_PREFIX = 'Warning';

/*
 * Schemas.
 */

const tablePacketSchema = v.strictObject({
  rows: v.array(
    v.custom<TableRow>(value => typeof value === 'object' && value !== null && !Array.isArray(value))
  ),
  columnTypes: v.unknown(),
  selection: tableDisplaySchema.entries.selection
});

const vegaPacketSchema = v.strictObject({specJson: v.string()});

const svgPacketSchema = v.strictObject({
  figure: v.strictObject({
    markup: v.unknown(),
    marks: v.optional(v.unknown()),
    marksError: v.optional(v.unknown()),
    pickMap: v.optional(v.unknown())
  }),
  rows: v.union([
    v.strictObject({value: v.unknown()}),
    v.strictObject({error: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))})
  ])
});

/*
 * Helpers.
 */

/**
 * A run's outcome, from the list `.typerion$run` returns: its error, with the path of a file base R
 * failed to open as `unopened`, or each shared value, with each that only R can use by its class.
 */
export function readRunOutcome(
  node: RJsNode,
  files?: RFileReturnContext
): (
  | {
      readonly exports: Readonly<Record<string, unknown>>;
      readonly code: Readonly<Record<string, string>>;
      readonly rShares: readonly SharedName[];
    }
  | {
      readonly error: string;
      readonly package?: MissingPackage;
      /** The web address a read of failed, as webR words it, which the lane words instead. */
      readonly unread?: string;
      readonly unopened?: string;
    }
) & {
  readonly table?: NativeTable;
  readonly display?: FigureValue;
  readonly fileControls: readonly NativeFileControl[] | undefined;
  readonly valueControls: readonly NativeValueControl[] | undefined;
} {
  const members = readMembers(node);
  const fileControls = readFileControls(members.get('fileControls'));
  const valueControls = readValueControls(members.get('valueControls'));
  const captured = members.has('display') ? readCapturedChart(members) : {};
  const error = members.get('error')?.values?.[0];
  if (typeof error === 'string') {
    const unread = members.get('unread')?.values?.[0];
    if (typeof unread === 'string') {
      return {error, fileControls, valueControls, unread, ...captured};
    }
    const name = members.get('package')?.values?.[0];
    const parsed = v.safeParse(missingPackageSchema, {ecosystem: 'cran', name});
    const unopened = members.get('unopened')?.values?.[0];
    const failure = parsed.success
      ? {error, fileControls, valueControls, package: parsed.output, ...captured}
      : {error, fileControls, valueControls, ...captured};
    return typeof unopened === 'string' ? {...failure, unopened} : failure;
  }
  const classes = readMembers(members.get('classes') ?? {type: 'null'});
  const exports: Record<string, unknown> = Object.create(null);
  const code: Record<string, string> = Object.create(null);
  const shared = readMembers(members.get('shared') ?? {type: 'null'});
  const rShares = Array.from(shared, ([name, value]) => ({name, type: computeRSharedType(value)}));
  const picks: RPickCache = new Map();
  for (const [name, value] of shared) {
    const read = readRValue(value, 0, files, picks);
    if (read === undefined) {
      code[name] = readClass(classes.get(name));
    } else {
      exports[name] = read.value;
    }
  }
  const shown = readShown(members);
  if ('oversized' in shown) {
    return {error: shown.oversized, fileControls, valueControls};
  }
  return {exports, code, rShares, fileControls, valueControls, ...shown};
}

/** @sideEffect Restores the child worker's captured chart backing and column metadata. */
function readCapturedChart(members: ReadonlyMap<string, RJsNode>): {
  readonly display: FigureValue;
  readonly table: NativeTable;
} {
  const parsed = v.safeParse(figureValueSchema, readRValue(members.get('display')!)?.value);
  if (!parsed.success) {
    throw new TypeError(`R reported an invalid captured chart: ${parsed.issues[0].message}`);
  }
  const oversized = describeOversizedFigure(parsed.output);
  if (oversized !== undefined) {
    throw new RangeError(oversized);
  }
  const table = members.get('table');
  if (table === undefined) {
    throw new TypeError('R reported a captured chart without its backing.');
  }
  return {display: parsed.output, table: readTable(readRValue(table)?.value)};
}

/** What a run shows: its table and its chart, or why its chart is too large to show. */
function readShown(
  members: ReadonlyMap<string, RJsNode>
): {readonly table?: NativeTable; readonly display?: FigureValue} | {readonly oversized: string} {
  const shown: {table?: NativeTable; display?: FigureValue} = {};
  if (members.has('display')) {
    return readCapturedChart(members);
  }
  const vega = members.get('vega');
  if (vega !== undefined) {
    return readVega(vega);
  }
  const plotly = members.get('plotly');
  if (plotly !== undefined) {
    return readPlotly(plotly);
  }
  const svg = members.get('svg');
  if (svg !== undefined) {
    return readRawSvg(svg);
  }
  const chart = members.get('chart');
  if (chart !== undefined) {
    return readSvg(chart);
  }
  const table = members.get('table');
  if (table !== undefined) {
    shown.table = readTable(readRValue(table)?.value);
  }
  return shown;
}

function readVega(
  node: RJsNode
): {readonly display: FigureValue; readonly table?: NativeTable} | {readonly oversized: string} {
  const packet = v.safeParse(vegaPacketSchema, readRValue(node)?.value);
  if (!packet.success) {
    throw new TypeError(`R reported an invalid captured chart: ${packet.issues[0].message}`);
  }
  const spec = normalizeChartSpec(JSON.parse(packet.output.specJson));
  const display = computeChartDisplay(spec);
  const oversized = describeOversizedFigure(display);
  if (oversized !== undefined) {
    return {oversized};
  }
  const rows = readSpecRows(spec);
  return rows === undefined ? {display} : {display, table: {rows}};
}

function readRawSvg(node: RJsNode): {readonly display: FigureValue} | {readonly oversized: string} {
  const markup = readRValue(node)?.value;
  const oversized = typeof markup === 'string' ? describeOversizedFigure({kind: 'svg', markup}) : undefined;
  if (oversized !== undefined) {
    return {oversized};
  }
  const parsed = v.safeParse(figureValueSchema, {kind: 'svg', markup});
  if (!parsed.success) {
    throw new TypeError(`R reported an invalid SVG: ${parsed.issues[0].message}`);
  }
  return {display: parsed.output};
}

/** @sideEffect Restores the native chart rows' column metadata after admitting the SVG. */
function readSvg(
  node: RJsNode
): {readonly table?: NativeTable; readonly display: FigureValue} | {readonly oversized: string} {
  const packet = v.safeParse(svgPacketSchema, readRValue(node)?.value);
  if (!packet.success) {
    throw new Error(`R reported an invalid SVG chart packet: ${packet.issues[0].message}`);
  }
  const {figure, rows} = packet.output;
  if ((figure.marks === undefined) === (figure.marksError === undefined)) {
    throw new Error('R must report all SVG chart marks or a marks error.');
  }
  if (typeof figure.markup === 'string') {
    const oversized = describeOversizedFigure({kind: 'svg', markup: figure.markup});
    if (oversized !== undefined) {
      return {oversized};
    }
  }
  const parsed = v.safeParse(figureValueSchema, {
    kind: 'svg',
    ...figure,
    ...('error' in rows ? {dataError: rows.error} : {})
  });
  if (!parsed.success) {
    throw new Error(`R reported an invalid SVG figure: ${parsed.issues[0].message}`);
  }
  if ('error' in rows) {
    return {display: parsed.output};
  }
  return {display: parsed.output, table: readTable(rows.value)};
}

function readPlotly(
  node: RJsNode
): {readonly table?: NativeTable; readonly display?: FigureValue} | {readonly oversized: string} {
  const value = readRValue(node)?.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('R reported an invalid Plotly figure.');
  }
  const packet = value as Record<string, unknown>;
  const chartRows = readPlotlyRows(packet.rows);
  const admitted = admitPlotlyFigure(packet, chartRows);
  if ('oversized' in admitted) {
    return admitted;
  }
  const table = readPlotlyTable(chartRows.value);
  return table === undefined ? admitted : {...admitted, table};
}

function readPlotlyRows(rows: unknown): Record<string, unknown> {
  if (typeof rows !== 'object' || rows === null || Array.isArray(rows)) {
    throw new Error('R reported invalid Plotly chart data.');
  }
  return rows as Record<string, unknown>;
}

function admitPlotlyFigure(
  packet: Record<string, unknown>,
  chartRows: Record<string, unknown>
): {readonly display: FigureValue} | {readonly oversized: string} {
  const figure = buildPlotlyFigure(packet);
  if (typeof chartRows.error === 'string') {
    figure.dataError = chartRows.error;
  }
  if (typeof packet.figureJson === 'string' && typeof packet.plotlyVersion === 'string') {
    const oversized = describeOversizedFigure({
      kind: 'plotly',
      figureJson: packet.figureJson,
      plotlyVersion: packet.plotlyVersion
    });
    if (oversized !== undefined) {
      return {oversized};
    }
  }
  const parsed = v.safeParse(figureValueSchema, figure);
  if (!parsed.success) {
    throw new Error(`R reported an invalid Plotly figure: ${parsed.issues[0].message}`);
  }
  return {display: parsed.output};
}

function buildPlotlyFigure(packet: Record<string, unknown>): Record<string, unknown> {
  const figure: Record<string, unknown> = {
    kind: 'plotly',
    figureJson: packet.figureJson,
    plotlyVersion: packet.plotlyVersion
  };
  if (packet.alt !== null && packet.alt !== undefined) {
    figure.alt = packet.alt;
  }
  if (packet.inkColors !== null && packet.inkColors !== undefined) {
    figure.inkColors = packet.inkColors;
  }
  return figure;
}

function readPlotlyTable(value: unknown): NativeTable | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsedRows = v.safeParse(tablePacketSchema.entries.rows, value);
  if (!parsedRows.success) {
    throw new Error(`R reported invalid Plotly chart rows: ${parsedRows.issues[0].message}`);
  }
  return parsedRows.output.length === 0 ? undefined : {rows: parsedRows.output};
}

function readFileControls(node: RJsNode | undefined): readonly NativeFileControl[] | undefined {
  if (node === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(nativeFileControlsSchema, readRValue(node)?.value);
  if (!parsed.success) {
    throw new Error(`R reported an invalid file control: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function readValueControls(node: RJsNode | undefined): readonly NativeValueControl[] | undefined {
  if (node === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(nativeValueControlsSchema, readRValue(node)?.value);
  if (!parsed.success) {
    throw new Error(`R reported an invalid value control: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/** @sideEffect Restores the table's column metadata onto its admitted rows. */
function readTable(value: unknown): NativeTable {
  const parsed = v.safeParse(tablePacketSchema, value);
  if (!parsed.success) {
    throw new Error(`R reported an invalid table: ${parsed.issues[0].message}`);
  }
  const {rows, columnTypes, selection} = parsed.output;
  try {
    restoreTableColumns({value: rows, columns: new Map([[rows, columnTypes]]), dates: new Map()});
  } catch (error) {
    throw new Error(`R reported invalid table column metadata: ${String(error)}`);
  }
  if (selection === undefined) {
    return {rows};
  }
  return {rows, selection};
}

/**
 * What a run printed, as log entries. R writes messages and warnings to standard error, and only a
 * warning's text says which.
 */
export function readPrintedEntries(output: readonly RPrinted[]): readonly LaneLogEntry[] {
  return output.flatMap((entry): LaneLogEntry[] => {
    if (typeof entry.data !== 'string' || (entry.type !== 'stdout' && entry.type !== 'stderr')) {
      return [];
    }
    return [{level: readLevel(entry.type, entry.data), text: entry.data}];
  });
}

function readLevel(stream: 'stdout' | 'stderr', text: string): LaneLogEntry['level'] {
  if (stream === 'stdout') {
    return 'log';
  }
  return text.startsWith(WARNING_PREFIX) ? 'warn' : 'info';
}

function readClass(node: RJsNode | undefined): string {
  const rClass = node?.values?.[0];
  return typeof rClass === 'string' ? rClass : 'object';
}
