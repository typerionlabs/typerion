import * as v from 'valibot';

import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import type {NativeTableScope} from '#/sandbox/nativeTable.ts';
import {readMembers, readRValue} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';
import type {TablePicks} from '#/sandbox/tableSelection.ts';
import type {NativeTable} from '#/sandbox/workerLane.ts';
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
const optionsSchema = v.pipe(
  v.strictObject({
    select: v.nullable(v.picklist(['one', 'many'], "select takes NULL, 'one', or 'many'.")),
    key: v.nullable(v.string('key names a column as a string, or NULL.'))
  }),
  v.check(
    options => options.select !== null || options.key === null,
    "A table key needs select = 'one' or 'many'."
  )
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

const state: {body: Body | undefined} = {body: undefined};

/**
 * Authored values remain native R data across the trusted bootstrap.
 * @sideEffect Updates the current body's bridge state.
 */
export function dispatch(): unknown {
  const runtime = readRuntime();
  const bridge = readBridge(runtime);
  const phase = readScalar(bridge, 'phase');
  const owner = readOwner(bridge);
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

/*
 * Helpers.
 */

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
    throw new TypeError('table takes an R data.frame, not a list or an array.');
  }
  return readDecoded(data, 'data');
}

function readOptions(bridge: RWorkerEnvironment): {
  readonly select: 'one' | 'many' | undefined;
  readonly key: string | undefined;
} {
  const parsed = v.safeParse(optionsSchema, readDecoded(bridge.get('options').toJs(), 'options'));
  if (!parsed.success) {
    throw new TypeError(parsed.issues[0].message);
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

/** Explicit native list nodes keep empty arrays and raw names out of data.frame inference. */
function list(values: (NativeList | NativeScalar)[], names: (string | null)[] | null = null): NativeList {
  return {type: 'list', names, values};
}
