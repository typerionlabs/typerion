/*
 * Values crossing between R and the other languages, by the value model. Into R, a value is written as
 * R source that builds it, so R's own parser makes it and no conversion guesses at its shape: rows of
 * plain objects become a data frame, a list of numbers a numeric vector, a calendar day a `Date` and an
 * instant a `POSIXct`. Out of R,
 * `to_js` in `runCell.R` describes a value as a tagged list, which `readRValue` turns into its
 * JavaScript value.
 */

import type {ResultColumn, ResultColumnType} from '@typerionlabs/format';
import {
  CALENDAR_DATE_TYPE,
  isCalendarDate,
  isClockTime,
  markCalendarDate
} from '@typerionlabs/format/temporal';

import {makeTransportPick, readTransportPick} from '#/sandbox/pickTransport.ts';
import {describePickType, PICK_PREFLIGHT_WORK_LIMIT} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {readReaderFileKey} from '#/sandbox/readerFiles.ts';
import type {
  NativeFileStart,
  ReaderFileOwner,
  ReaderFileResolver,
  ReaderFileValue
} from '#/sandbox/readerFiles.ts';
import {attachTableColumns, checkTableColumnNames, readTableColumns} from '#/sandbox/tableColumns.ts';
import type {LaneInput} from '#/sandbox/workerLane.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Types.
 */

/** An R object as webR's `toJs` gives it: a vector's values, or a list's named members. */
export type RJsNode = {
  readonly type: string;
  readonly names?: readonly string[] | null;
  readonly values?: readonly unknown[];
};

export type RPickCache = Map<
  number,
  | {readonly state: 'pending'; readonly data: RJsNode}
  | {readonly state: 'ready'; readonly data: RJsNode; readonly value: object}
>;

/** The captured request limits which live namespaces may supply an original file. */
export type RFileReturnContext = {
  readonly owner: ReaderFileOwner;
  readonly inputOrigins: readonly string[];
  readonly read: ReaderFileResolver;
};

type ScalarKind = 'number' | 'boolean' | 'string' | 'date' | 'datetime';

type FrameColumn = {
  readonly name: string;
  readonly values: readonly unknown[];
  readonly type: ResultColumnType;
};

/*
 * Constants.
 */

/**
 * How deep a value nests at most, counted from the value itself, so writing or reading one stays
 * bounded and a value that holds itself ends.
 */
const MAX_DEPTH = 6;
const MAX_PICK_COMPARISON_DEPTH = 256;
const MAX_ARRAY_LENGTH = 2 ** 32 - 1;
const pickIds = {next: 0, values: new WeakMap<object, number>()};

const EMPTY_FILE_STARTS: readonly NativeFileStart[] = [];

/** A backslash, a quote, or a control character, which an R string literal writes escaped. */
const R_ESCAPED_PATTERN = /[\\"]|[^ -~\u0080-\uffff]/g;

/** The escapes R writes by name. Other control characters are written by their code. */
const R_STRING_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  '"': '\\"',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t'
};

const NUL = '\u0000';

const R_SCALAR_TYPES: Readonly<Record<string, string>> = {
  null: 'null',
  file: 'File',
  bytes: 'Uint8Array'
};

const COLUMN_TYPE_BY_R_KIND: Readonly<Record<string, ResultColumnType>> = {
  num: 'number',
  lgl: 'boolean',
  chr: 'text',
  factor: 'text',
  date: 'date',
  time: 'datetime'
};

const EMPTY_R_COLUMN: Readonly<Record<ResultColumnType, string>> = {
  number: 'numeric(0)',
  text: 'character(0)',
  boolean: 'logical(0)',
  date: 'as.Date(character(0))',
  datetime: 'as.POSIXct(character(0), tz = "UTC")',
  time: 'character(0)',
  bytes: 'list()',
  other: 'list()'
};

const MISSING_R_COLUMN: Readonly<Record<ResultColumnType, string>> = {
  number: 'NA_real_',
  text: 'NA_character_',
  boolean: 'NA',
  date: 'as.Date(NA_real_, origin = "1970-01-01")',
  datetime: 'as.POSIXct(NA_real_, origin = "1970-01-01", tz = "UTC")',
  time: 'NA_character_',
  bytes: 'list(NULL)',
  other: 'list(NULL)'
};

/*
 * Helpers.
 */

/**
 * R peers keep their native namespaces. Other values cross as R source, each written on its own so
 * nesting depth counts from that value.
 * @throws When a value can't be written, saying why.
 */
export function writeRInputs(
  inputs: Readonly<Record<string, LaneInput>>,
  files?: ReaderFileResolver,
  owner?: ReaderFileOwner
): string {
  return writeRNamedList(
    Object.entries(inputs).map(([path, input]) => {
      const values =
        input.language === 'r'
          ? 'list()'
          : writeRNamedList(
              Object.entries(input.values).map(([name, value]) => [
                name,
                writeRLiteral(value, 0, files, owner)
              ])
            );
      const fields: (readonly [string, string])[] = [
        ['language', writeRString(input.language)],
        ['values', values],
        ['leftBehind', writeRLiteral(input.leftBehind)]
      ];
      if (input.modulePath !== undefined) {
        fields.push(['modulePath', writeRString(input.modulePath)]);
      }
      return [path, writeRNamedList(fields)];
    })
  );
}

/** Native starts carry keys, while R receives only the canonical file values owned by this request. */
export function writeRFileControls(
  controls: readonly NativeFileStart[] = EMPTY_FILE_STARTS,
  files: ReaderFileResolver,
  owner: ReaderFileOwner
): string {
  return `list(${controls
    .map(control =>
      writeRNamedList([
        ['kind', writeRString(control.kind)],
        ['id', String(control.id)],
        ['label', writeRLiteral(control.label)],
        ['exportName', writeRLiteral(control.exportName)],
        [
          'value',
          writeRNamedList([
            ['key', writeRString(control.value.key)],
            ['revision', String(control.value.revision)],
            [
              'files',
              `list(${control.value.fileKeys
                .map(key => writeRFileValue(files(owner.modulePath, owner.generation, key)))
                .join(', ')})`
            ]
          ])
        ]
      ])
    )
    .join(', ')})`;
}

/**
 * R source that builds `value`: `NULL`, a vector, a named `list`, or a data frame for rows of plain
 * objects that share their keys. Anything R can't hold, such as a function, is `NULL`.
 * @throws When a string holds the NUL character, which no R string can, or the value nests deeper than
 * `MAX_DEPTH`.
 */
export function writeRLiteral(
  value: unknown,
  depth = 0,
  files?: ReaderFileResolver,
  owner?: ReaderFileOwner
): string {
  if (depth > MAX_DEPTH) {
    throw new Error(`R reads a value nested at most ${MAX_DEPTH} deep, and this one goes deeper.`);
  }
  const pick = readTransportPick(value);
  if (pick !== undefined) {
    const data =
      pick.kind === 'point' || pick.kind === 'points'
        ? writeRNamedList(
            Object.entries(pick).map(([name, member]) => {
              if (name === 'rows' && Array.isArray(member)) {
                return [name, writeRTable(member, depth + 1, readTableColumns(member), files, owner)];
              }
              if (name === 'row') {
                return [name, writeRColumnValue(member, depth + 1, files, owner)];
              }
              return [name, writeRLiteral(member, depth + 1, files, owner)];
            })
          )
        : writeRLiteral(pick, depth, files, owner);
    return `.typerion$pick_value(${data}, ${readRPickId(value)}, ${writeRLiteral(readRCategoryKeys(pick))})`;
  }
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (value instanceof File) {
    if (files === undefined || owner === undefined) {
      throw new Error('Native file values need their current staging namespace.');
    }
    return writeRFileValue(files(owner.modulePath, owner.generation, readReaderFileKey(value)));
  }
  const collection = writeRCollection(value, depth, files, owner);
  if (collection !== undefined) {
    return collection;
  }
  const scalar = computeScalarKind(value);
  if (scalar !== undefined) {
    return writeRVector(scalar, [value]);
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    return writeRList(Object.entries(value), depth, files, owner);
  }
  return 'NULL';
}

function writeRCollection(
  value: unknown,
  depth: number,
  files: ReaderFileResolver | undefined,
  owner: ReaderFileOwner | undefined
): string | undefined {
  if (value instanceof Uint8Array) {
    return value.length === 0 ? 'raw(0)' : `as.raw(c(${Array.from(value).join(', ')}))`;
  }
  if (Array.isArray(value)) {
    return writeRArray(value, depth, readTableColumns(value), files, owner);
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return writeRArray(
      Array.from(value as unknown as ArrayLike<number | bigint>),
      depth,
      undefined,
      files,
      owner
    );
  }
  if (value instanceof Set) {
    return writeRArray([...value], depth, undefined, files, owner);
  }
  if (value instanceof Map) {
    return writeRList(
      [...value].map(([key, member]) => [String(key), member] as const),
      depth,
      files,
      owner
    );
  }
  return undefined;
}

function readRCategoryKeys(pick: PickData): unknown {
  if (pick.kind === 'xy') {
    return {x: readRCategoryKeys(pick.x), y: readRCategoryKeys(pick.y)};
  }
  if (pick.kind === 'point') {
    return readRPointKeys(pick.x);
  }
  if (pick.kind !== 'axis' || pick.part.kind !== 'categories') {
    return null;
  }
  const text = pick.part.categories.map(String);
  const numbers = text.map(Number).filter((number, index) => String(number) === text[index]);
  return {text, numbers};
}

function readRPointKeys(value: unknown): unknown {
  const isWord = typeof value === 'string' || typeof value === 'number';
  const number =
    isWord || typeof value === 'boolean' || value === null || value instanceof Date
      ? Number(value)
      : Number.NaN;
  return {
    text: isWord ? String(value) : null,
    number,
    numericWord: isWord && String(number) === String(value) ? number : null
  };
}

function readRPickId(value: unknown): number {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('Invalid chart pick identity.');
  }
  const previous = pickIds.values.get(value);
  if (previous !== undefined) {
    return previous;
  }
  const id = ++pickIds.next;
  pickIds.values.set(value, id);
  return id;
}

/**
 * The JavaScript value of what R shared, from its tagged description, or `undefined` for a value only
 * R can use, such as a function or a model. A vector of one value is that value, as `x <- 3` reads as
 * `3`, a data frame is its rows, and a missing value is `null`.
 */
export function readRValue(
  node: RJsNode,
  depth = 0,
  files?: RFileReturnContext,
  picks: RPickCache = new Map()
): {readonly value: unknown} | undefined {
  const members = readMembers(node);
  switch (readText(members.get('t'))) {
    case 'pick':
      return readRPick(members, depth, files, picks);
    case 'file':
      return {value: readRFileValue(members, files)};
    case 'bytes':
      return {value: Uint8Array.from((members.get('v')?.values ?? []) as readonly number[])};
    case 'null':
      return {value: null};
    case 'table':
      return {value: readTable(members, depth, files, picks)};
    case 'named':
      return readNamed(members);
    case 'object':
      return depth > MAX_DEPTH ? undefined : {value: readObject(members, depth, files, picks)};
    case 'array':
      return depth > MAX_DEPTH ? undefined : {value: readArray(members, depth, files, picks)};
    case 'r':
    case undefined:
      return undefined;
    default:
      return readVector(members, 'scalar');
  }
}

function readRPick(
  members: ReadonlyMap<string, RJsNode>,
  depth: number,
  files: RFileReturnContext | undefined,
  picks: RPickCache
): {readonly value: unknown} | undefined {
  const id = readGeneration(members.get('id'));
  const data = members.get('data');
  if (id === undefined || data === undefined) {
    return undefined;
  }
  const existing = picks.get(id);
  if (existing !== undefined) {
    if (existing.state === 'pending') {
      throw new Error(`R pick ${id} has a recursive or incomplete identity.`);
    }
    if (!equalPickData(existing.data, data)) {
      throw new Error(`R pick ${id} has conflicting payloads.`);
    }
    return {value: existing.value};
  }
  picks.set(id, {state: 'pending', data});
  try {
    const decoded = readRValue(data, depth, files, picks);
    if (decoded === undefined) {
      picks.delete(id);
      return undefined;
    }
    const value = makeTransportPick(normalizeRPick(decoded.value));
    picks.set(id, {state: 'ready', data, value});
    return {value};
  } catch (error) {
    picks.delete(id);
    throw error;
  }
}

function equalPickData(left: RJsNode, right: RJsNode): boolean {
  const seen = new WeakMap<object, WeakSet<object>>();
  const count = {value: 0};
  function compare(a: unknown, b: unknown, depth: number): boolean {
    if (depth > MAX_PICK_COMPARISON_DEPTH || ++count.value > PICK_PREFLIGHT_WORK_LIMIT) {
      throw new Error('R pick payload comparison exceeded its limit.');
    }
    if (Object.is(a, b)) {
      return true;
    }
    if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
      return false;
    }
    return compareObjects(a, b, depth);
  }

  function compareObjects(a: object, b: object, depth: number): boolean {
    if (Array.isArray(a) !== Array.isArray(b)) {
      return false;
    }
    const matches = seen.get(a);
    if (matches?.has(b)) {
      return true;
    }
    if (matches === undefined) {
      seen.set(a, new WeakSet([b]));
    } else {
      matches.add(b);
    }
    const aKeys = Object.getOwnPropertyNames(a);
    const bKeys = Object.getOwnPropertyNames(b);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    return aKeys.every(key => {
      const aField = Object.getOwnPropertyDescriptor(a, key);
      const bField = Object.getOwnPropertyDescriptor(b, key);
      return (
        aField !== undefined &&
        bField !== undefined &&
        'value' in aField &&
        'value' in bField &&
        compare(aField.value, bField.value, depth + 1)
      );
    });
  }
  return compare(left, right, 0);
}

function normalizeRPick(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || !('kind' in value)) {
    return value;
  }
  switch (value.kind) {
    case 'xy':
      return normalizeRXY(value);
    case 'axis':
      return normalizeRAxisPick(value);
    default:
      return value;
  }
}

function normalizeRXY(value: object): unknown {
  if (!('x' in value) || !('y' in value)) {
    return value;
  }
  return {kind: 'xy', x: normalizeRPick(value.x), y: normalizeRPick(value.y)};
}

function normalizeRAxisPick(value: object): unknown {
  if (!('axis' in value) || !('part' in value)) {
    return value;
  }
  return {kind: 'axis', axis: normalizeRAxis(value.axis), part: normalizeRPart(value.part)};
}

function normalizeRAxis(value: unknown): unknown {
  if (value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, member]) => [
      key,
      key === 'extent' || key === 'categories' || key === 'colors' ? asRArray(member) : member
    ])
  );
}

function normalizeRPart(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, member]) => [
      key,
      key === 'range' || key === 'categories' || key === 'points' ? asRArray(member) : member
    ])
  );
}

function asRArray(value: unknown): readonly unknown[] {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

/** A list's members by name, as `toJs` gives a named R list. */
export function readMembers(node: RJsNode): ReadonlyMap<string, RJsNode> {
  const names = node.names ?? [];
  return new Map(names.map((name, index) => [name, (node.values?.[index] ?? {type: 'null'}) as RJsNode]));
}

/** The checked TypeScript shape of an R export, retaining empty vectors' and factors' native types. */
export function computeRSharedType(node: RJsNode): string {
  return readRType(node, 'value', 0) ?? 'R';
}

function readRType(node: RJsNode, shape: 'value' | 'column', depth: number): string | undefined {
  if (depth > MAX_DEPTH) {
    return undefined;
  }
  const fields = readMembers(node);
  const kind = readText(fields.get('t'));
  if (kind !== undefined && Object.hasOwn(R_SCALAR_TYPES, kind)) {
    return R_SCALAR_TYPES[kind];
  }
  switch (kind) {
    case 'pick':
      return describeRPickType(node, depth);
    case 'table':
      return readRTableType(fields, depth);
    case 'named':
      return readRNamedType(fields, depth);
    case 'object':
      return readRObjectType(fields, depth);
    case 'array':
      return readRArrayType(fields, shape, depth);
    default:
      return readRVectorType(fields, kind, shape);
  }
}

/** A pick's type from the axis it holds, or `unknown` for a pick of marks or one that doesn't decode. */
function describeRPickType(node: RJsNode, depth: number): string {
  try {
    const decoded = readRValue(node, depth);
    const data = decoded === undefined ? undefined : readTransportPick(decoded.value);
    return (data === undefined ? undefined : describePickType(data)) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function readRTableType(fields: ReadonlyMap<string, RJsNode>, depth: number): string {
  const names = readStrings(fields.get('names'));
  const entries = (fields.get('columns')?.values ?? []).flatMap((column, index) => {
    const type = readRType(column as RJsNode, 'column', depth + 1);
    const name = names[index];
    if (type === undefined || name === undefined) {
      return [];
    }
    return [[name, type] as const];
  });
  return `${writeRObjectType(entries)}[]`;
}

function readRNamedType(fields: ReadonlyMap<string, RJsNode>, depth: number): string | undefined {
  const type = readRType(fields.get('value') ?? {type: 'null'}, 'column', depth + 1);
  if (type === undefined) {
    return undefined;
  }
  return writeRObjectType(readStrings(fields.get('names')).map(name => [name, type]));
}

function readRObjectType(fields: ReadonlyMap<string, RJsNode>, depth: number): string {
  const names = readStrings(fields.get('names'));
  const entries = (fields.get('values')?.values ?? []).flatMap((value, index) => {
    const type = readRType(value as RJsNode, 'value', depth + 1);
    const name = names[index];
    if (type === undefined || name === undefined) {
      return [];
    }
    return [[name, type] as const];
  });
  return writeRObjectType(entries);
}

function readRArrayType(
  fields: ReadonlyMap<string, RJsNode>,
  shape: 'value' | 'column',
  depth: number
): string | undefined {
  const types = (fields.get('values')?.values ?? []).map(value =>
    readRType(value as RJsNode, 'value', depth + 1)
  );
  if (shape === 'column' && types.some(type => type === undefined)) {
    return undefined;
  }
  const unique = [...new Set(types.filter(type => type !== undefined))];
  const union = unique.length === 0 ? 'unknown' : unique.join('|');
  return shape === 'column' ? union : `(${union})[]`;
}

function readRVectorType(
  fields: ReadonlyMap<string, RJsNode>,
  kind: string | undefined,
  shape: 'value' | 'column'
): string | undefined {
  const scalar = computeRScalarType(kind, fields);
  if (scalar === undefined) {
    return undefined;
  }
  const values = (readVector(fields, 'column')?.value ?? []) as readonly unknown[];
  const type = values.includes(null) ? `${scalar}|null` : scalar;
  return shape === 'column' || checkIsScalarVector(fields, values.length) ? type : `(${type})[]`;
}

function computeRScalarType(
  kind: string | undefined,
  fields: ReadonlyMap<string, RJsNode>
): string | undefined {
  switch (kind) {
    case 'num':
      return 'number';
    case 'lgl':
      return 'boolean';
    case 'chr':
      return 'string';
    case 'date':
      return CALENDAR_DATE_TYPE;
    case 'time':
      return 'Date';
    case 'factor': {
      const levels = readStrings(fields.get('levels'));
      return levels.length === 0 ? 'string' : levels.map(level => JSON.stringify(level)).join('|');
    }
    default:
      return undefined;
  }
}

function writeRObjectType(entries: readonly (readonly [string, string])[]): string {
  if (entries.length === 0) {
    return 'Record<string,never>';
  }
  return `{${entries.map(([name, type]) => `${JSON.stringify(name)}:${type}`).join(';')}}`;
}

/** A vector stays an array when its dimensions require one, even with a single value. */
function readVector(
  members: ReadonlyMap<string, RJsNode>,
  shape: 'scalar' | 'column'
): {readonly value: unknown} | undefined {
  const kind = readText(members.get('t'));
  if (kind === undefined || !['num', 'lgl', 'chr', 'date', 'time', 'factor'].includes(kind)) {
    return undefined;
  }
  const nan = new Set(kind === 'num' ? members.get('nan')?.values : []);
  const values = (members.get('v')?.values ?? []).map((item, index) =>
    nan.has(index + 1) ? Number.NaN : convertVectorValue(kind, item)
  );
  return shape === 'scalar' && checkIsScalarVector(members, values.length)
    ? {value: values[0]}
    : {value: values};
}

function checkIsScalarVector(fields: ReadonlyMap<string, RJsNode>, length: number): boolean {
  return length === 1 && readText(fields.get('shape')) !== 'array';
}

function convertVectorValue(kind: string, item: unknown): unknown {
  if (item === null || item === undefined) {
    return null;
  }
  if (kind === 'date' && typeof item === 'string') {
    return markCalendarDate(new Date(`${item}T00:00:00.000Z`));
  }
  return kind === 'time' && typeof item === 'string' ? new Date(item) : item;
}

/** A data frame as rows. A column containing a value only R can read is left out. */
function readTable(
  members: ReadonlyMap<string, RJsNode>,
  depth: number,
  files: RFileReturnContext | undefined,
  picks: RPickCache
): readonly Readonly<Record<string, unknown>>[] {
  const count = readGeneration(members.get('count'));
  if (count === undefined) {
    throw new TypeError('An R frame must have a nonnegative integer row count.');
  }
  const kept = readFrameColumns(members, depth, files, picks);
  if (count > MAX_ARRAY_LENGTH) {
    throw new RangeError('An R frame has more rows than a JavaScript array can hold.');
  }
  if (kept.some(column => column.values.length !== count)) {
    throw new TypeError('An R frame column does not match its row count.');
  }
  const rows = Array.from({length: count}, (_, row) =>
    Object.fromEntries(kept.map(column => [column.name, column.values[row]]))
  );
  if (kept.length > 0) {
    return attachTableColumns(
      rows,
      kept.map(column => ({
        name: column.name,
        type: column.type,
        hasBlank: column.values.some(value => value === null || value === undefined)
      }))
    );
  }
  return rows;
}

function readFrameColumns(
  members: ReadonlyMap<string, RJsNode>,
  depth: number,
  files: RFileReturnContext | undefined,
  picks: RPickCache
): readonly FrameColumn[] {
  if (
    (members.get('names')?.values?.length ?? 0) > MAX_TABLE_COLUMNS ||
    (members.get('columns')?.values?.length ?? 0) > MAX_TABLE_COLUMNS
  ) {
    throw new RangeError(`A table shows at most ${MAX_TABLE_COLUMNS} columns, and this R frame has more.`);
  }
  const names = readStrings(members.get('names'));
  checkTableColumnNames(names);
  const columns = (members.get('columns')?.values ?? []).map(column => {
    const fields = readMembers(column as RJsNode);
    const kind = readText(fields.get('t'));
    if (kind === 'array' && depth <= MAX_DEPTH) {
      const values = (fields.get('values')?.values ?? []).map(member =>
        readRValue(member as RJsNode, depth + 1, files, picks)
      );
      return values.some(value => value === undefined)
        ? undefined
        : {value: values.map(value => value?.value), type: 'other' as const};
    }
    return readFrameVector(fields, kind);
  });
  return names.flatMap((name, index) => {
    const column = columns[index];
    return column === undefined
      ? []
      : [{name, values: column.value as readonly unknown[], type: column.type}];
  });
}

function readFrameVector(fields: ReadonlyMap<string, RJsNode>, kind: string | undefined) {
  if (kind === 'bytes') {
    return {
      value: (fields.get('v')?.values ?? []).map(byte => Uint8Array.of(byte as number)),
      type: 'bytes' as const
    };
  }
  const vector = readVector(fields, 'column');
  const type = COLUMN_TYPE_BY_R_KIND[kind ?? ''];
  return vector === undefined || type === undefined ? undefined : {...vector, type};
}

/** A named vector, `c(a = 1, b = 2)`, as an object of its names. */
function readNamed(members: ReadonlyMap<string, RJsNode>): {readonly value: unknown} | undefined {
  const names = readStrings(members.get('names'));
  const vector = readVector(readMembers(members.get('value') ?? {type: 'null'}), 'column');
  if (vector === undefined) {
    return undefined;
  }
  const values = vector.value as readonly unknown[];
  return {value: Object.fromEntries(names.map((name, index) => [name, values[index]]))};
}

/** A list with every member named, as an object. A member only R can read is left out. */
function readObject(
  members: ReadonlyMap<string, RJsNode>,
  depth: number,
  files: RFileReturnContext | undefined,
  picks: RPickCache
): Readonly<Record<string, unknown>> {
  const names = readStrings(members.get('names'));
  const entries = (members.get('values')?.values ?? []).flatMap((member, index) => {
    const read = readRValue(member as RJsNode, depth + 1, files, picks);
    const name = names[index];
    return read === undefined || name === undefined ? [] : [[name, read.value] as const];
  });
  return Object.fromEntries(entries);
}

/** A list without names, as an array of its members. A member only R can read is left out. */
function readArray(
  members: ReadonlyMap<string, RJsNode>,
  depth: number,
  files: RFileReturnContext | undefined,
  picks: RPickCache
): readonly unknown[] {
  return (members.get('values')?.values ?? []).flatMap(member => {
    const read = readRValue(member as RJsNode, depth + 1, files, picks);
    return read === undefined ? [] : [read.value];
  });
}

function readText(node: RJsNode | undefined): string | undefined {
  const value = node?.values?.[0];
  return typeof value === 'string' ? value : undefined;
}

function readStrings(node: RJsNode | undefined): readonly string[] {
  return (node?.values ?? []).map(value => (typeof value === 'string' ? value : ''));
}

function readRFileValue(members: ReadonlyMap<string, RJsNode>, files: RFileReturnContext | undefined): File {
  const referenceKey = readText(members.get('key'));
  const modulePath = readText(members.get('modulePath'));
  const generation = readGeneration(members.get('generation'));
  if (
    files === undefined ||
    referenceKey === undefined ||
    modulePath === undefined ||
    generation === undefined
  ) {
    throw new Error('A native file result lost its owned reference.');
  }
  if (modulePath === files.owner.modulePath) {
    if (generation !== files.owner.generation) {
      throw new Error('A native file result belongs to a retired cell generation.');
    }
  } else if (!files.inputOrigins.includes(modulePath)) {
    throw new Error('A native file result belongs to a namespace outside this cell’s inputs.');
  }
  return files.read(modulePath, generation, referenceKey).file;
}

function readGeneration(node: RJsNode | undefined): number | undefined {
  const value = node?.values?.[0];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function computeScalarKind(value: unknown): ScalarKind | undefined {
  if (typeof value === 'number' || typeof value === 'bigint') {
    return 'number';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'string' || isClockTime(value)) {
    return 'string';
  }
  if (value instanceof Date) {
    return isCalendarDate(value) ? 'date' : 'datetime';
  }
  return undefined;
}

function writeRFileValue({path, file, key, modulePath, generation}: ReaderFileValue): string {
  return `.typerion$file_value(${writeRString(path)}, ${writeRString(file.name)}, ${file.size}, ${writeRString(file.type)}, reference_keys = ${writeRString(key)}, namespaces = ${writeRString(modulePath)}, generations = ${generation})`;
}

/**
 * An array as R builds it: a vector when its values share one scalar kind, with `null` as `NA`, a
 * data frame when they are rows of plain objects with the same keys, and a list otherwise.
 */
function writeRArray(
  values: readonly unknown[],
  depth: number,
  columns: readonly ResultColumn[] | undefined,
  files: ReaderFileResolver | undefined,
  owner: ReaderFileOwner | undefined
): string {
  if (columns !== undefined) {
    if (values.length === 0) {
      return writeRTable([], depth, columns, files, owner);
    }
    if (checkAreRows(values)) {
      return writeRTable(values, depth, columns, files, owner);
    }
  }
  const present = values.filter(value => value !== null && value !== undefined);
  const kinds = new Set(present.map(computeScalarKind));
  const [kind] = kinds;
  if (kinds.size === 1 && kind !== undefined) {
    return writeRVector(kind, values);
  }
  if (present.length > 0 && present.length === values.length && checkAreRows(present)) {
    return writeRTable(present, depth, undefined, files, owner);
  }
  return `list(${values.map(value => writeRLiteral(value, depth + 1, files, owner)).join(', ')})`;
}

function writeRVector(kind: ScalarKind, values: readonly unknown[]): string {
  if (kind === 'date') {
    const days = values.map(value => {
      if (value === null || value === undefined || Number.isNaN((value as Date).getTime())) {
        return 'NA_character_';
      }
      return writeRString((value as Date).toISOString().slice(0, 10));
    });
    return `as.Date(c(${days.join(', ')}))`;
  }
  if (kind === 'datetime') {
    const milliseconds = values.map(value =>
      value === null || value === undefined || Number.isNaN((value as Date).getTime())
        ? 'NA_real_'
        : String((value as Date).getTime())
    );
    return `.typerion$date_value(c(${milliseconds.join(', ')}))`;
  }
  const items = values.map(value =>
    value === null || value === undefined ? 'NA' : writeRScalar(kind, value)
  );
  return items.length === 1 ? (items[0] ?? 'NA') : `c(${items.join(', ')})`;
}

function writeRScalar(kind: Exclude<ScalarKind, 'date' | 'datetime'>, value: unknown): string {
  switch (kind) {
    case 'number':
      return writeRNumber(Number(value));
    case 'boolean':
      return value === true ? 'TRUE' : 'FALSE';
    case 'string':
      return writeRString(isClockTime(value) ? value.__typerionTime : String(value));
  }
}

function writeRNumber(value: number): string {
  if (Number.isNaN(value)) {
    return 'NaN';
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? 'Inf' : '-Inf';
  }
  return String(value);
}

/** @throws When `text` holds the NUL character, which no R string can. */
function writeRString(text: string): string {
  if (text.includes(NUL)) {
    throw new Error("R can't hold a string with the NUL character in it, so this cell can't read one.");
  }
  const escaped = text.replace(R_ESCAPED_PATTERN, character => {
    const escape = R_STRING_ESCAPES[character];
    return escape ?? `\\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`;
  });
  return `"${escaped}"`;
}

/**
 * A list with every member named, its names written as strings, so any name, even an empty one or one
 * R reads as a word of its own, stays a name.
 */
function writeRList(
  entries: readonly (readonly [string, unknown])[],
  depth: number,
  files: ReaderFileResolver | undefined,
  owner: ReaderFileOwner | undefined
): string {
  return writeRNamedList(
    entries.map(([name, member]) => [name, writeRLiteral(member, depth + 1, files, owner)])
  );
}

/** A list of members already written as R source, by name, with any other attributes it has. */
function writeRNamedList(
  members: readonly (readonly [string, string])[],
  attributes: readonly string[] = []
): string {
  const values = members.map(([, member]) => member).join(', ');
  const names = `names = ${writeRNames(members.map(([name]) => name))}`;
  return `structure(${[`list(${values})`, names, ...attributes].join(', ')})`;
}

function writeRNames(names: readonly string[]): string {
  return names.length === 0 ? 'character(0)' : `c(${names.map(writeRString).join(', ')})`;
}

/** Rows of plain objects with the same keys. */
function checkAreRows(values: readonly unknown[]): values is readonly Readonly<Record<string, unknown>>[] {
  const first = values[0];
  if (typeof first !== 'object' || first === null || Array.isArray(first) || first instanceof Date) {
    return false;
  }
  const keys = Object.keys(first);
  return values.every(
    value =>
      typeof value === 'object' &&
      value !== null &&
      readTransportPick(value) === undefined &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).length === keys.length &&
      keys.every(key => Object.hasOwn(value, key))
  );
}

/**
 * Rows as a data frame, built as R stores one, so a column may have any name, even `row.names`. A
 * column whose values are of more than one kind is a list column, which keeps each as it is.
 */
function writeRTable(
  rows: readonly Readonly<Record<string, unknown>>[],
  depth: number,
  declared: readonly ResultColumn[] | undefined,
  files: ReaderFileResolver | undefined,
  owner: ReaderFileOwner | undefined
): string {
  const names = declared?.map(column => column.name) ?? Object.keys(rows[0] ?? {});
  const declaredByName = new Map(declared?.map(column => [column.name, column]) ?? []);
  const columns = names.map((name): readonly [string, string] => {
    const values = rows.map(row => row[name]);
    const declaration = declaredByName.get(name);
    if (declaration !== undefined) {
      if (values.length === 0) {
        return [name, EMPTY_R_COLUMN[declaration.type]];
      }
      if (values.every(value => value === null || value === undefined)) {
        return [name, `rep(${MISSING_R_COLUMN[declaration.type]}, ${values.length})`];
      }
    }
    const kinds = new Set(
      values.filter(value => value !== null && value !== undefined).map(computeScalarKind)
    );
    const [kind] = kinds;
    if (kinds.size > 1 || kinds.has(undefined) || declaration?.type === 'other') {
      return [
        name,
        `list(${values.map(value => writeRColumnValue(value, depth + 1, files, owner)).join(', ')})`
      ];
    }
    // A column of one value is still a vector, and a column of no values a missing one per row.
    const vector = kind === undefined ? `rep(NA, ${values.length})` : writeRVector(kind, values);
    return [name, vector];
  });
  const rowNames = rows.length === 0 ? 'row.names = integer(0)' : `row.names = c(NA, -${rows.length}L)`;
  return writeRNamedList(columns, ['class = "data.frame"', rowNames]);
}

/** List-column members keep array shape even when an array holds one scalar. */
function writeRColumnValue(
  value: unknown,
  depth: number,
  files: ReaderFileResolver | undefined,
  owner: ReaderFileOwner | undefined
): string {
  if (depth > MAX_DEPTH) {
    throw new Error(`R reads a value nested at most ${MAX_DEPTH} deep, and this one goes deeper.`);
  }
  if (readTransportPick(value) !== undefined) {
    return writeRLiteral(value, depth, files, owner);
  }
  if (Array.isArray(value)) {
    const columns = readTableColumns(value);
    if (columns !== undefined) {
      return writeRArray(value, depth, columns, files, owner);
    }
    return `list(${value.map(member => writeRColumnValue(member, depth + 1, files, owner)).join(', ')})`;
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return writeRNamedList(
      Object.entries(value).map(([name, member]) => [
        name,
        writeRColumnValue(member, depth + 1, files, owner)
      ])
    );
  }
  return writeRLiteral(value, depth, files, owner);
}
