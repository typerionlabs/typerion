import * as v from 'valibot';

import {computeChartDisplay, readChartSchema, VEGA_LITE_SCHEMA} from '#/sandbox/figures.ts';
import {createNativeControls} from '#/sandbox/nativeControls.ts';
import type {NativeControls, NativeStart} from '#/sandbox/nativeControls.ts';
import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import type {NativeTableScope} from '#/sandbox/nativeTable.ts';
import {readMembers, readRValue} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';
import type {TablePicks} from '#/sandbox/tableSelection.ts';
import type {NativeTable} from '#/sandbox/workerLane.ts';
import {controlSnapshotsSchema, nativeValueControlsSchema} from '#/schemas/controls.ts';
import type {ControlSnapshot, NativeValueControl} from '#/schemas/controls.ts';
import {rowIdsSchema, tableMatchSchema} from '#/schemas/tables.ts';

/*
 * Types.
 */

type RWorkerObject = {
  readonly get: (name: string | number) => RWorkerObject;
  readonly toJs: () => RJsNode;
  readonly type: () => string;
};

type RWorkerEnvironment = RWorkerObject & {
  readonly bind: (name: string, value: boolean) => void;
};

type RWorkerApi = {
  readonly RCall: new (values: RWorkerObject[]) => RWorkerObject & {readonly eval: () => RWorkerObject};
  readonly RSymbol: new (value: string) => RWorkerObject;
  readonly RInteger: new (values: readonly number[]) => RWorkerObject;
  readonly RList: new (value: NativeList) => RWorkerObject;
  readonly RObject: new (value: undefined) => RWorkerObject;
};

type NativeScalar = string | number | boolean | null | undefined;
type NativeList = {
  readonly type: 'list';
  readonly names: (string | null)[] | null;
  readonly values: (NativeList | NativeScalar)[];
};

type Owner = {readonly run: number; readonly generation: number; readonly modulePath: string};
type Body = {
  readonly owner: Owner;
  scope: NativeTableScope | undefined;
  phase: 'body' | 'collected' | 'ended';
};

type RunControls = {readonly owner: Owner; readonly controls: NativeControls};

/*
 * Constants.
 */

const SCALAR_TYPES: readonly string[] = ['string', 'number', 'boolean'];

/*
 * Schemas.
 */

const ownerIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const ownerSchema = v.strictObject({
  run: ownerIdSchema,
  generation: ownerIdSchema,
  modulePath: v.string()
});
/** R refuses a wrong `select` or `key` in the author's own terms before the options cross. */
const optionsSchema = v.pipe(
  v.strictObject({
    select: v.nullable(v.picklist(['one', 'many'])),
    key: v.nullable(v.string())
  }),
  v.check(options => options.select !== null || options.key === null, 'A key needs a select.')
);
const picksSchema = v.strictObject({
  picked: v.union([
    v.strictObject({kind: v.literal('rows'), rowIds: rowIdsSchema}),
    v.strictObject({...tableMatchSchema.entries, kind: v.literal('match')})
  ]),
  revision: ownerIdSchema
});

/*
 * Script.
 */

const state: {body: Body | undefined; controls: RunControls | undefined} = {
  body: undefined,
  controls: undefined
};

/**
 * Authored values remain native R data across the trusted bootstrap.
 * @sideEffect Updates the current body's bridge state.
 */
export function dispatch(): unknown {
  const runtime = readRuntime();
  const bridge = readBridge(runtime);
  const phase = readScalar(bridge, 'phase');
  const owner = readOwner(bridge);
  if (phase === 'spec') {
    return readSpec(runtime, bridge);
  }
  if (phase === 'control') {
    return new runtime.RList(makeValueControl(owner, bridge));
  }
  if (phase === 'chart') {
    return collectChart(runtime, owner);
  }
  return dispatchTable(runtime, bridge, phase, owner);
}

/*
 * Helpers.
 */

function readSpec(runtime: RWorkerApi, bridge: RWorkerEnvironment): RWorkerObject {
  const spec = readDecoded(bridge.get('chart_spec').toJs(), 'chart spec');
  const schema = readChartSchema(spec);
  if (schema !== undefined && schema !== VEGA_LITE_SCHEMA) {
    return new runtime.RObject(undefined);
  }
  const display = computeChartDisplay(spec);
  return new runtime.RList(list([display.specJson], ['specJson']));
}

/** @sideEffect Updates the current table body's bridge state. */
function dispatchTable(
  runtime: RWorkerApi,
  bridge: RWorkerEnvironment,
  phase: unknown,
  owner: Owner
): unknown {
  switch (phase) {
    case 'table':
      bridge.bind('active', true);
      return new runtime.RInteger(showTable(admitBody(owner), bridge));
    case 'collect':
      return collectTable(runtime, admitBody(owner));
    case 'end':
      try {
        endBody(owner);
      } finally {
        bridge.bind('active', false);
      }
      return new runtime.RObject(undefined);
    default:
      throw new Error('This R table bridge phase is not supported.');
  }
}

function collectChart(runtime: RWorkerApi, owner: Owner): RWorkerObject {
  const chart =
    state.controls !== undefined && checkSameOwner(state.controls.owner, owner)
      ? state.controls.controls.readChart()
      : undefined;
  if (chart === undefined) {
    return new runtime.RObject(undefined);
  }
  return new runtime.RList(
    list([writeNativeValue(chart.display), writeTable(chart.table)], ['display', 'table'])
  );
}

/**
 * A control's start, or TypeScript's refusal as `refusal`, which R raises as its own error.
 * @sideEffect Makes the control, and its run's controls on the run's first.
 */
function makeValueControl(owner: Owner, bridge: RWorkerEnvironment): NativeList {
  const call = readControlCall(bridge);
  const {kind, id, nth, options} = call;
  const controls = readRunControls(owner, bridge);
  try {
    if (kind === 'chartPick' && 'source' in call) {
      const figure = readDecoded(bridge.get('chart_figure').toJs(), 'chart figure');
      const rows = readDecoded(bridge.get('chart_rows').toJs(), 'chart rows');
      admitBody(owner);
      bridge.bind('active', true);
      return writeStart(controls.make(kind, id, nth, {...options, figure, rows, source: call.source}));
    }
    return writeStart(controls.make(kind, id, nth, options));
  } catch (error) {
    return list([readMessage(error)], ['refusal']);
  }
}

function readControlCall(bridge: RWorkerEnvironment): NativeValueControl & {readonly nth: number} {
  const kind = readScalar(bridge, 'control_kind');
  const options = readDecoded(bridge.get('control_options').toJs(), 'control options');
  const parsed = v.safeParse(nativeValueControlsSchema, [
    {
      kind,
      id: readScalar(bridge, 'control_id'),
      options,
      ...readChartSource(bridge, kind, options)
    }
  ]);
  if (!parsed.success) {
    throw new TypeError(`This R control bridge cannot read its control: ${parsed.issues[0].message}`);
  }
  const nth = readScalar(bridge, 'control_nth');
  if (typeof nth !== 'number') {
    throw new TypeError('This R control bridge has an invalid nth.');
  }
  return {...parsed.output[0], nth};
}

function readChartSource(bridge: RWorkerEnvironment, kind: unknown, options: unknown) {
  if (
    kind !== 'chartPick' ||
    Object.hasOwn(options as object, 'axes') ||
    Object.hasOwn(options as object, 'plotly')
  ) {
    return {};
  }
  return {source: readDecoded(bridge.get('chart_source').toJs(), 'chart source')};
}

/** @sideEffect Replaces the last run's controls on a new run's first control. */
function readRunControls(owner: Owner, bridge: RWorkerEnvironment): NativeControls {
  if (state.controls !== undefined && checkSameOwner(state.controls.owner, owner)) {
    return state.controls.controls;
  }
  const controls = createNativeControls(readKeptStarts(bridge));
  state.controls = {owner, controls};
  return controls;
}

function readKeptStarts(bridge: RWorkerEnvironment): readonly ControlSnapshot[] {
  const starts = readScalar(bridge, 'value_starts');
  if (typeof starts !== 'string') {
    throw new TypeError('This R control bridge has no kept starts.');
  }
  // JSON leaves out a key whose value is undefined, which the strict schema still names.
  const kept: unknown = JSON.parse(starts);
  const restored = Array.isArray(kept)
    ? kept.map((start: unknown) => ({label: undefined, exportName: undefined, ...(start as object)}))
    : kept;
  const parsed = v.safeParse(controlSnapshotsSchema, restored);
  if (!parsed.success) {
    throw new TypeError(`This R control bridge cannot read its kept starts: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function readMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeStart(start: NativeStart): NativeList {
  if (start.kind === 'datetime') {
    return list(
      [start.kind, start.epochMs, start.timeZone, start.wallClock],
      ['kind', 'epochMs', 'timeZone', 'wallClock']
    );
  }
  if (start.kind === 'chartPick') {
    return list([start.kind, writePickData(start.value)], ['kind', 'value']);
  }
  const value = Array.isArray(start.value)
    ? list(start.value.map(item => writeStartScalar(item)))
    : writeStartScalar(start.value);
  return list([start.kind, value], ['kind', 'value']);
}

/** @sideEffect Captures the completed body's display packet as native R lists. */
function collectTable(runtime: RWorkerApi, body: Body): RWorkerObject {
  body.phase = 'collected';
  const table = body.scope?.read();
  return table === undefined ? new runtime.RObject(undefined) : new runtime.RList(writeTable(table));
}

/** @sideEffect Captures display values and binds the current body's native row positions. */
function showTable(body: Body, bridge: RWorkerEnvironment): readonly number[] {
  if (body.phase !== 'body') {
    throw new Error('table must be called while its cell body is running.');
  }
  if (body.scope !== undefined) {
    throw new Error('A cell body can show only one table.');
  }
  const rows = readFrame(bridge);
  const scope = createNativeTableScope(readPicks(bridge));
  body.scope = scope;
  const prepared = scope.prepare(rows);
  prepared();
  const {select, key} = readOptions(bridge);
  return prepared(select, key) ?? [];
}

function readFrame(bridge: RWorkerEnvironment): unknown {
  const data = bridge.get('data').toJs();
  if (readMembers(data).get('t')?.values?.[0] !== 'table') {
    throw new TypeError('table takes a data frame.');
  }
  return readDecoded(data, 'data');
}

function readOptions(bridge: RWorkerEnvironment): {
  readonly select: 'one' | 'many' | undefined;
  readonly key: string | undefined;
} {
  const parsed = v.safeParse(optionsSchema, readDecoded(bridge.get('options').toJs(), 'options'));
  if (!parsed.success) {
    throw new TypeError(`This R table bridge cannot read its options: ${parsed.issues[0].message}`);
  }
  return {select: parsed.output.select ?? undefined, key: parsed.output.key ?? undefined};
}

function readPicks(bridge: RWorkerEnvironment): TablePicks | undefined {
  const value = readDecoded(bridge.get('picks').toJs(), 'picks');
  if (value === null) {
    return undefined;
  }
  const parsed = v.safeParse(picksSchema, value);
  if (!parsed.success) {
    throw new TypeError(`This R table bridge cannot read its picks: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function readRuntime(): RWorkerApi {
  const names = ['RCall', 'RSymbol', 'RInteger', 'RList', 'RObject'] as const;
  for (const name of names) {
    if (typeof Reflect.get(globalThis, name) !== 'function') {
      throw new Error(`This webR worker does not expose the supported public ${name} constructor.`);
    }
  }
  return globalThis as unknown as RWorkerApi;
}

function readBridge(runtime: RWorkerApi): RWorkerEnvironment {
  const bridge = new runtime.RCall([new runtime.RSymbol('globalenv')])
    .eval()
    .get('.typerion')
    .get('table_bridge');
  if (bridge.type() !== 'environment' || !('bind' in bridge) || typeof bridge.bind !== 'function') {
    throw new Error('The current R table bridge must be a native R environment.');
  }
  return bridge as RWorkerEnvironment;
}

function readScalar(bridge: RWorkerEnvironment, name: string): unknown {
  const node = bridge.get(name).toJs();
  if (node.values?.length !== 1) {
    throw new Error(`The current R table bridge has an invalid ${name}.`);
  }
  return node.values[0];
}

function readOwner(bridge: RWorkerEnvironment): Owner {
  const parsed = v.safeParse(ownerSchema, {
    run: readScalar(bridge, 'run'),
    generation: readScalar(bridge, 'generation'),
    modulePath: readScalar(bridge, 'modulePath')
  });
  if (!parsed.success) {
    throw new Error('The current R table bridge has no valid cell body owner.');
  }
  return parsed.output;
}

function checkSameOwner(first: Owner, second: Owner): boolean {
  return (
    first.run === second.run &&
    first.generation === second.generation &&
    first.modulePath === second.modulePath
  );
}

/** @sideEffect Releases a body's captured rows and expires its callbacks. */
function discardBody(body: Body): void {
  body.scope?.end();
  body.scope = undefined;
  body.phase = 'ended';
}

/** @sideEffect Admits one current owner or refuses a retired body. */
function admitBody(owner: Owner): Body {
  const previous = state.body;
  if (previous !== undefined) {
    if (checkSameOwner(previous.owner, owner)) {
      if (previous.phase === 'ended') {
        throw new Error('This R table cell body has already ended.');
      }
      return previous;
    }
    checkReplacement(previous, owner);
  }
  const body: Body = {owner, scope: undefined, phase: 'body'};
  state.body = body;
  return body;
}

/** @sideEffect Discards a body that a stale owner attempted to replace. */
function checkReplacement(previous: Body, owner: Owner): void {
  if (previous.phase !== 'ended' || owner.run <= previous.owner.run) {
    discardBody(previous);
    throw new Error('This R table bridge belongs to a different or stale cell body.');
  }
}

/** @sideEffect Ends the matching body's selection scope. */
function endBody(owner: Owner): void {
  clearRunControls(owner);
  const body = state.body;
  if (body === undefined) {
    state.body = {owner, scope: undefined, phase: 'ended'};
    return;
  }
  if (!checkSameOwner(body.owner, owner)) {
    discardBody(body);
    throw new Error('This R table cleanup belongs to a different or stale cell body.');
  }
  discardBody(body);
}

/** @sideEffect Releases the matching run's captured control source. */
function clearRunControls(owner: Owner): void {
  if (state.controls !== undefined && checkSameOwner(state.controls.owner, owner)) {
    state.controls = undefined;
  }
}

function readDecoded(node: RJsNode, field: string): unknown {
  const decoded = readRValue(node);
  if (decoded === undefined) {
    throw new TypeError(`This R table bridge cannot read its ${field}.`);
  }
  return decoded.value;
}

function writeTable(table: NativeTable): NativeList {
  const rows = list(table.rows.map(row => writeRecord(row)));
  const columns = list((readTableColumns(table.rows) ?? []).map(column => writeRecord(column)));
  if (table.selection === undefined) {
    return list([rows, columns], ['rows', 'columnTypes']);
  }
  const {mode, key} = table.selection;
  const selection = key === undefined ? list([mode], ['mode']) : list([mode, key], ['mode', 'key']);
  return list([rows, columns, selection], ['rows', 'columnTypes', 'selection']);
}

function writeRecord(record: Readonly<Record<string, unknown>>): NativeList {
  const entries = Object.entries(record);
  return list(
    entries.map(([, value]) => {
      if (value === null || value === undefined || SCALAR_TYPES.includes(typeof value)) {
        return value as NativeScalar;
      }
      throw new TypeError('The canonical R table contains an unsupported captured cell.');
    }),
    entries.map(([name]) => name)
  );
}

function writePickData(value: unknown): NativeList | NativeScalar {
  if (value === null || typeof value !== 'object') {
    return writePickScalar(value);
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return writePickList(value);
}

function writePickList(value: object): NativeList {
  if (Array.isArray(value)) {
    return list(value.map(item => writePickData(item)));
  }
  const entries = Object.entries(value);
  return list(
    entries.map(([, item]) => writePickData(item)),
    entries.map(([name]) => name)
  );
}

function writePickScalar(value: unknown): NativeScalar {
  if (value === null || value === undefined) {
    return value;
  }
  return writeStartScalar(value);
}

function writeStartScalar(value: unknown): NativeScalar {
  if (SCALAR_TYPES.includes(typeof value)) {
    return value as NativeScalar;
  }
  throw new TypeError('A control started at a value R reads as no plain scalar.');
}

function writeNativeValue(value: unknown): NativeList | NativeScalar {
  if (checkIsNativeScalar(value)) {
    return value as NativeScalar;
  }
  if (Array.isArray(value)) {
    return list(value.map(writeNativeValue));
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    return list(
      entries.map(([, item]) => writeNativeValue(item)),
      entries.map(([name]) => name)
    );
  }
  throw new TypeError('A chart pick contains a value R cannot read.');
}

function checkIsNativeScalar(value: unknown): value is NativeScalar {
  return value === null || value === undefined || SCALAR_TYPES.includes(typeof value);
}

/** Explicit native list nodes keep empty arrays and raw names out of data.frame inference. */
function list(values: (NativeList | NativeScalar)[], names: (string | null)[] | null = null): NativeList {
  return {type: 'list', names, values};
}
