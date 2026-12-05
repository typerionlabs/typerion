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
  readonly dates: ReadonlyMap<Date, {readonly isDay: boolean; readonly positions: ReadonlySet<number>}>;
};

type ColumnSource = {readonly kind: 'typed' | 'parser'; readonly value: readonly unknown[]};

/*
 * Constants.
 */

const TABLE_COLUMN_KEYS = ['columnTypes', 'columns'] as const;

const EMPTY_DATE_RESTORE = {
  aliases: new Map<number, Date>(),
  calendar: new Set<Date>()
};

/*
 * Schemas.
 */

const columnSchema = v.strictObject({
  name: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
  type: v.picklist(['number', 'text', 'boolean', 'date', 'datetime', 'time', 'bytes', 'other']),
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

const dateAliasesSchema = v.map(
  v.instance(Date),
  v.strictObject({
    isDay: v.boolean(),
    positions: v.set(v.pipe(v.number(), v.integer(), v.minValue(0)))
  })
);

/*
 * Helpers.
 */

/** Refuses names that would overwrite a table's columns when its rows become objects. */
export function checkTableColumnNames(names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) {
      throw new TypeError(
        `This table has repeated column name \`${name}\`. Give each column a different name before sharing it between languages.`
      );
    }
    seen.add(name);
  }
}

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
  const dates = new Map<Date, {isDay: boolean; positions: Set<number>}>();
  const cursor = {position: 0};
  const isDataGraph = visitTableArrays(value, new WeakSet(), rows => {
    if (rows instanceof Date) {
      const group = dates.get(rows) ?? {isDay: isCalendarDate(rows), positions: new Set<number>()};
      group.positions.add(cursor.position++);
      dates.set(rows, group);
      return;
    }
    const source = readColumnSource(rows);
    if (source !== undefined) {
      sources.set(rows, source);
    }
  });
  if (!isDataGraph) {
    return {value, columns, dates: new Map()};
  }
  for (const source of sources.values()) {
    if (!checkColumnSourceData(source)) {
      return {value, columns, dates: new Map()};
    }
  }
  for (const [rows, source] of sources) {
    columns.set(rows, parseColumnSource(source));
  }
  return {value, columns, dates};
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
    !('dates' in transport) ||
    !Object.hasOwn(transport, 'dates') ||
    !(transport.dates instanceof Map) ||
    Object.keys(transport).length !== 3
  ) {
    throw new TypeError("This table's private transport envelope isn't valid.");
  }
  const arrays = new Set<unknown[]>();
  const dates: Date[] = [];
  visitTableArrays(transport.value, new WeakSet(), value => {
    if (value instanceof Date) {
      dates.push(value);
    } else {
      arrays.add(value);
    }
  });
  const {aliases, calendar} =
    transport.dates.size === 0 ? EMPTY_DATE_RESTORE : checkDateAliases(transport.dates, dates);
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
  for (const date of calendar) {
    markCalendarDate(date);
  }
  return aliases.size === 0
    ? transport.value
    : restoreDateGraph(transport.value, aliases, {position: 0, seen: new WeakSet()});
}

/** Checks occurrence positions before any received array or date is changed. */
function checkDateAliases(metadata: unknown, dates: readonly Date[]) {
  const parsed = v.safeParse(dateAliasesSchema, metadata);
  if (!parsed.success) {
    throw new TypeError("This calendar date's private metadata must name a date in its value.");
  }
  const aliases = new Map<number, Date>();
  const calendar = new Set<Date>();
  for (const [date, group] of parsed.output) {
    if (group.positions.size === 0) {
      throw new TypeError("This calendar date's private metadata must name a date in its value.");
    }
    for (const position of group.positions) {
      if (aliases.has(position) || !Object.is(dates[position]?.getTime(), date.getTime())) {
        throw new TypeError("This calendar date's private metadata must name a date in its value.");
      }
      aliases.set(position, date);
    }
  }
  for (const [date, group] of parsed.output) {
    if (group.isDay) {
      calendar.add(date);
    }
  }
  return {aliases, calendar};
}

/**
 * WebKit clones each Date reference separately. Occurrence positions restore the original aliases
 * without relying on cloned Date identity or changing unmarked timestamps into calendar days.
 * @sideEffect Replaces date references in the received graph and advances `cursor`.
 */
function restoreDateGraph(
  value: unknown,
  aliases: ReadonlyMap<number, Date>,
  cursor: {position: number; readonly seen: WeakSet<object>}
): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (value instanceof Date) {
    return aliases.get(cursor.position++) ?? value;
  }
  if (cursor.seen.has(value)) {
    return value;
  }
  cursor.seen.add(value);
  if (value instanceof Map) {
    return restoreDateMap(value, aliases, cursor);
  }
  if (value instanceof Set) {
    return restoreDateSet(value, aliases, cursor);
  }
  if (!checkIsNativeLeaf(value)) {
    restoreDateProperties(value, aliases, cursor);
  }
  return value;
}

/** @sideEffect Restores map keys and values while preserving their insertion order. */
function restoreDateMap(
  value: Map<unknown, unknown>,
  aliases: ReadonlyMap<number, Date>,
  cursor: {position: number; readonly seen: WeakSet<object>}
): Map<unknown, unknown> {
  const entries = [...value].map(
    ([key, member]) =>
      [restoreDateGraph(key, aliases, cursor), restoreDateGraph(member, aliases, cursor)] as const
  );
  value.clear();
  for (const [key, member] of entries) {
    value.set(key, member);
  }
  return value;
}

/** @sideEffect Restores set members while preserving their insertion order. */
function restoreDateSet(
  value: Set<unknown>,
  aliases: ReadonlyMap<number, Date>,
  cursor: {position: number; readonly seen: WeakSet<object>}
): Set<unknown> {
  const members = [...value].map(member => restoreDateGraph(member, aliases, cursor));
  value.clear();
  for (const member of members) {
    value.add(member);
  }
  return value;
}

/** @sideEffect Restores data-property date references and advances `cursor`. */
function restoreDateProperties(
  value: object,
  aliases: ReadonlyMap<number, Date>,
  cursor: {position: number; readonly seen: WeakSet<object>}
): void {
  for (const name of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      continue;
    }
    const restored = restoreDateGraph(descriptor.value, aliases, cursor);
    if (restored !== descriptor.value) {
      Object.defineProperty(value, name, {...descriptor, value: restored});
    }
  }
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
  if (value instanceof Uint8Array) {
    return 'bytes';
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
