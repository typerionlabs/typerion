import type {ResultColumn} from '@typerionlabs/format';
import {isCalendarDate, isClockTime, markCalendarDate} from '@typerionlabs/format/temporal';
import * as v from 'valibot';

import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Types.
 */

export type TableCloneTransport = {
  readonly value: unknown;
  readonly columns: ReadonlyMap<unknown[], readonly ResultColumn[]>;
  readonly days: ReadonlySet<number>;
};

type ColumnSource = {readonly kind: 'typed' | 'parser'; readonly value: readonly unknown[]};

/*
 * Constants.
 */

const TABLE_COLUMN_KEYS = ['columnTypes', 'columns'] as const;

/*
 * Schemas.
 */

const columnSchema = v.strictObject({
  name: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
  type: v.picklist(['number', 'text', 'boolean', 'date', 'datetime', 'time', 'other']),
  hasBlank: v.boolean()
});

const columnsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_TABLE_COLUMNS),
  v.array(columnSchema)
);

const parserColumnsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_TABLE_COLUMNS),
  v.array(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
);

/*
 * Helpers.
 */

/**
 * Attaches schema to a newly owned result array without making it part of its public values.
 * @sideEffect Attaches `columnTypes` to `rows`.
 */
export function attachTableColumns<Row>(rows: Row[], columns: readonly ResultColumn[]): Row[] {
  Object.defineProperty(rows, 'columnTypes', {value: columns, enumerable: false, configurable: true});
  return rows;
}

/** Reads typed column metadata, including query results and empty tables. */
export function readTableColumns(rows: readonly unknown[]): readonly ResultColumn[] | undefined {
  const source = readColumnSource(rows);
  if (source === undefined || !checkColumnSourceData(source)) {
    return undefined;
  }
  return parseColumnSource(source);
}

/** Reads declared kinds or infers them from raw values without formatting or retaining a second table. */
export function describeTableColumns(
  rows: readonly Readonly<Record<string, unknown>>[]
): readonly ResultColumn[] | undefined {
  const declared = readTableColumns(rows);
  if (declared !== undefined) {
    return declared;
  }
  const names = listTableColumnNames(rows);
  if (names.length === 0 && rows.length === 0) {
    return undefined;
  }
  return names.map(name => {
    const kinds = new Set<ResultColumn['type']>();
    const blank = {hasBlank: false};
    for (const row of rows) {
      const value = Object.hasOwn(row, name) ? row[name] : undefined;
      if (value === null || value === undefined) {
        blank.hasBlank = true;
      } else {
        kinds.add(readKind(value));
      }
    }
    const kind = kinds.values().next().value ?? 'text';
    return {name, type: kinds.size > 1 ? 'text' : kind, hasBlank: blank.hasBlank};
  });
}

/** Counts and validates raw column names before any row's values are read. */
export function listTableColumnNames(rows: readonly Readonly<Record<string, unknown>>[]): readonly string[] {
  const names = new Set<string>();
  for (const row of rows) {
    for (const name of Object.keys(row)) {
      names.add(name);
      if (names.size > MAX_TABLE_COLUMNS) {
        throw new RangeError(`A table shows at most ${MAX_TABLE_COLUMNS} columns, and these rows have more.`);
      }
      if (name.length > MAX_TEXT_LENGTH) {
        throw new RangeError(`A table's column name holds at most ${MAX_TEXT_LENGTH} characters.`);
      }
    }
  }
  return [...names];
}

/** Sends schema only for data-property graphs, leaving accessor evaluation to the native clone. */
export function prepareTableClone(value: unknown): TableCloneTransport {
  const sources = new Map<unknown[], ColumnSource>();
  const columns = new Map<unknown[], readonly ResultColumn[]>();
  // Date aliases need occurrence IDs because native cloning need not retain their object identity.
  const days = new Set<number>();
  const dateIndex = {next: 0};
  const isDataGraph = visitTableArrays(value, new WeakSet(), rows => {
    if (rows instanceof Date) {
      if (isCalendarDate(rows)) {
        days.add(dateIndex.next);
      }
      dateIndex.next += 1;
      return;
    }
    const source = readColumnSource(rows);
    if (source !== undefined) {
      sources.set(rows, source);
    }
  });
  if (!isDataGraph) {
    return {value, columns, days: new Set()};
  }
  for (const source of sources.values()) {
    if (!checkColumnSourceData(source)) {
      return {value, columns, days: new Set()};
    }
  }
  for (const [rows, source] of sources) {
    columns.set(rows, parseColumnSource(source));
  }
  return {value, columns, days};
}

/**
 * Restores schema only on the owned arrays in a received private transport envelope.
 * @sideEffect Attaches column schema to received arrays.
 */
export function restoreTableColumns(transport: unknown): unknown {
  if (
    typeof transport !== 'object' ||
    transport === null ||
    !('value' in transport) ||
    !Object.hasOwn(transport, 'value') ||
    !('columns' in transport) ||
    !Object.hasOwn(transport, 'columns') ||
    !(transport.columns instanceof Map) ||
    !('days' in transport) ||
    !Object.hasOwn(transport, 'days') ||
    !(transport.days instanceof Set) ||
    Object.keys(transport).length !== 3
  ) {
    throw new TypeError("This table's private transport envelope isn't valid.");
  }
  const arrays = new Set<unknown[]>();
  const dates = new Map<number, Date>();
  visitTableArrays(transport.value, new WeakSet(), value => {
    if (value instanceof Date) {
      dates.set(dates.size, value);
    } else {
      arrays.add(value);
    }
  });
  for (const day of transport.days) {
    if (typeof day !== 'number' || !Number.isSafeInteger(day) || !dates.has(day)) {
      throw new TypeError("This calendar date's private metadata must name a date in its value.");
    }
  }
  if (transport.columns.size > arrays.size) {
    throw new TypeError("This table's private transport metadata names too many arrays.");
  }
  const checked = [...transport.columns].map(([rows, columns]) => {
    if (!Array.isArray(rows) || !arrays.has(rows)) {
      throw new TypeError("This table's private transport metadata must name an array in its value.");
    }
    return {rows, columns: checkTableColumns(columns)};
  });
  for (const {rows, columns} of checked) {
    attachTableColumns(rows, columns);
  }
  for (const [index, day] of dates) {
    if (transport.days.has(index)) {
      markCalendarDate(day);
    }
  }
  return transport.value;
}

function checkTableColumns(columns: unknown): readonly ResultColumn[] {
  const source = createColumnSource('typed', columns);
  if (!checkColumnSourceData(source)) {
    throwColumnMetadataError(source, 'Received metadata must contain data properties.');
  }
  return parseColumnSource(source);
}

function readColumnSource(rows: readonly unknown[]): ColumnSource | undefined {
  const declared = Object.getOwnPropertyDescriptor(rows, 'columnTypes');
  if (declared !== undefined) {
    return Object.hasOwn(declared, 'value') ? createColumnSource('typed', declared.value) : undefined;
  }
  if (rows.length !== 0) {
    return undefined;
  }
  const parser = Object.getOwnPropertyDescriptor(rows, 'columns');
  return parser !== undefined && Object.hasOwn(parser, 'value')
    ? createColumnSource('parser', parser.value)
    : undefined;
}

function createColumnSource(kind: ColumnSource['kind'], value: unknown): ColumnSource {
  const label = kind === 'parser' ? 'parser column' : 'column';
  if (!Array.isArray(value)) {
    throw new TypeError(`This table's ${label} metadata isn't valid: expected an array.`);
  }
  if (value.length > MAX_TABLE_COLUMNS) {
    throw new TypeError(`This table's ${label} metadata isn't valid: at most ${MAX_TABLE_COLUMNS} columns.`);
  }
  return {kind, value};
}

// Valibot reads fields even while building errors, so descriptors must be safe before any parse.
function checkColumnSourceData(source: ColumnSource): boolean {
  for (let index = 0; index < source.value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(source.value, index);
    if (descriptor === undefined) {
      throwColumnMetadataError(source, 'Entries must be own data properties.');
    }
    if (!Object.hasOwn(descriptor, 'value')) {
      return false;
    }
    const value: unknown = descriptor.value;
    if (source.kind === 'typed') {
      if (!checkColumnFields(value, source)) {
        return false;
      }
    } else {
      requirePrimitiveColumnValue(value, source);
    }
  }
  return true;
}

function checkColumnFields(value: unknown, source: ColumnSource): boolean {
  if (value === null || typeof value !== 'object') {
    requirePrimitiveColumnValue(value, source);
    return true;
  }
  for (const name in columnSchema.entries) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name);
    if (descriptor === undefined) {
      throwColumnMetadataError(source, `The ${name} field must be an own data property.`);
    }
    if (!Object.hasOwn(descriptor, 'value')) {
      return false;
    }
    requirePrimitiveColumnValue(descriptor.value, source);
  }
  for (const name in value) {
    if (!Object.hasOwn(columnSchema.entries, name)) {
      throwColumnMetadataError(source, `The ${name} field isn't part of a column.`);
    }
  }
  return true;
}

function requirePrimitiveColumnValue(value: unknown, source: ColumnSource): void {
  if ((value !== null && typeof value === 'object') || typeof value === 'function') {
    throwColumnMetadataError(source, 'Column fields must hold primitive values.');
  }
}

function parseColumnSource(source: ColumnSource): readonly ResultColumn[] {
  if (source.kind === 'typed') {
    const parsed = v.safeParse(columnsSchema, source.value);
    if (!parsed.success) {
      throwColumnMetadataError(source, parsed.issues[0].message);
    }
    return parsed.output;
  }
  const parsed = v.safeParse(parserColumnsSchema, source.value);
  if (!parsed.success) {
    throwColumnMetadataError(source, parsed.issues[0].message);
  }
  return parsed.output.map(name => ({name, type: 'text', hasBlank: false}));
}

function throwColumnMetadataError(source: ColumnSource, reason: string): never {
  const label = source.kind === 'parser' ? 'parser column' : 'column';
  throw new TypeError(`This table's ${label} metadata isn't valid: ${reason}`);
}

/**
 * Accessors can change other properties, so their entire graph must travel without sidecars.
 * @sideEffect Calls `visit` for discovered arrays.
 */
function visitTableArrays(
  value: unknown,
  seen: WeakSet<object>,
  visit: (value: unknown[] | Date) => void
): boolean {
  if (typeof value !== 'object' || value === null) {
    return true;
  }
  if (value instanceof Date) {
    visit(value);
    return true;
  }
  if (seen.has(value)) {
    return true;
  }
  seen.add(value);
  if (value instanceof Map) {
    return visitMapEntries(value, seen, visit);
  }
  if (value instanceof Set) {
    return visitSetEntries(value, seen, visit);
  }
  if (Array.isArray(value)) {
    return visitArrayProperties(value, seen, visit);
  }
  if (!checkIsPlainRecord(value)) {
    return checkIsNativeLeaf(value);
  }
  return visitDataProperties(value, seen, visit);
}

/** @sideEffect Calls `visit` for the array and its data properties. */
function visitArrayProperties(
  value: unknown[],
  seen: WeakSet<object>,
  visit: (value: unknown[] | Date) => void
): boolean {
  if (checkHasAccessorColumns(value)) {
    return false;
  }
  visit(value);
  return visitDataProperties(value, seen, visit);
}

/** @sideEffect Mutates `seen` and calls `visit` through native Map entries. */
function visitMapEntries(
  value: ReadonlyMap<unknown, unknown>,
  seen: WeakSet<object>,
  visit: (value: unknown[] | Date) => void
): boolean {
  for (const [key, child] of Map.prototype.entries.call(value)) {
    if (!visitTableArrays(key, seen, visit) || !visitTableArrays(child, seen, visit)) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Mutates `seen` and calls `visit` through native Set entries. */
function visitSetEntries(
  value: ReadonlySet<unknown>,
  seen: WeakSet<object>,
  visit: (value: unknown[] | Date) => void
): boolean {
  for (const child of Set.prototype.values.call(value)) {
    if (!visitTableArrays(child, seen, visit)) {
      return false;
    }
  }
  return true;
}

function checkHasAccessorColumns(rows: readonly unknown[]): boolean {
  for (const name of TABLE_COLUMN_KEYS) {
    const descriptor = Object.getOwnPropertyDescriptor(rows, name);
    if (descriptor !== undefined && !Object.hasOwn(descriptor, 'value')) {
      return true;
    }
  }
  return false;
}

function checkIsPlainRecord(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @sideEffect Mutates `seen` and calls `visit` through data properties. */
function visitDataProperties(
  value: object,
  seen: WeakSet<object>,
  visit: (value: unknown[] | Date) => void
): boolean {
  for (const name of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      return false;
    }
    if (!visitTableArrays(descriptor.value, seen, visit)) {
      return false;
    }
  }
  return true;
}

function readKind(value: unknown): ResultColumn['type'] {
  if (value instanceof Date) {
    return isCalendarDate(value) ? 'date' : 'datetime';
  }
  if (isClockTime(value)) {
    return 'time';
  }
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return 'number';
    case 'string':
      return 'text';
    case 'boolean':
      return 'boolean';
    default:
      return 'other';
  }
}

function checkIsNativeLeaf(value: object): boolean {
  return (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    value instanceof Blob
  );
}
