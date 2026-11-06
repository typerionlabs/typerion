/*
 * Values crossing between R and the other languages, by the value model. Into R, a value is written as
 * R source that builds it, so R's own parser makes it and no conversion guesses at its shape: rows of
 * plain objects become a data frame, a list of numbers a numeric vector, a date a `POSIXct`. Out of R,
 * `to_js` in `runCell.R` describes a value as a tagged list, which `readRValue` turns into its
 * JavaScript value.
 */

import type {LaneInput} from '#/sandbox/workerLane.ts';

/*
 * Types.
 */

/** An R object as webR's `toJs` gives it: a vector's values, or a list's named members. */
export type RJsNode = {
  readonly type: string;
  readonly names?: readonly string[] | null;
  readonly values?: readonly unknown[];
};

type ScalarKind = 'number' | 'boolean' | 'string' | 'date';

/*
 * Constants.
 */

/**
 * How deep a value nests at most, counted from the value itself, so writing or reading one stays
 * bounded and a value that holds itself ends.
 */
const MAX_DEPTH = 6;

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

/*
 * Helpers.
 */

/**
 * What a cell receives of the cells it reads, as R source: each by its namespace, with each value
 * written on its own, so how deep a value nests counts from the value.
 * @throws When a value can't be written, saying why.
 */
export function writeRInputs(inputs: Readonly<Record<string, LaneInput>>): string {
  return writeRNamedList(
    Object.entries(inputs).map(([path, input]) => {
      const values = writeRNamedList(
        Object.entries(input.values).map(([name, value]) => [name, writeRLiteral(value)])
      );
      const fields: readonly (readonly [string, string])[] = [
        ['language', writeRString(input.language)],
        ['values', values],
        ['leftBehind', writeRLiteral(input.leftBehind)]
      ];
      return [path, writeRNamedList(fields)];
    })
  );
}

/**
 * R source that builds `value`: `NULL`, a vector, a named `list`, or a data frame for rows of plain
 * objects that share their keys. Anything R can't hold, such as a function, is `NULL`.
 * @throws When a string holds the NUL character, which no R string can, or the value nests deeper than
 * `MAX_DEPTH`.
 */
export function writeRLiteral(value: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) {
    throw new Error(`R reads a value nested at most ${MAX_DEPTH} deep, and this one goes deeper.`);
  }
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (Array.isArray(value)) {
    return writeRArray(value, depth);
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return writeRArray(Array.from(value as unknown as ArrayLike<number | bigint>), depth);
  }
  if (value instanceof Set) {
    return writeRArray([...value], depth);
  }
  if (value instanceof Map) {
    return writeRList(
      [...value].map(([key, member]) => [String(key), member] as const),
      depth
    );
  }
  const scalar = computeScalarKind(value);
  if (scalar !== undefined) {
    return writeRVector(scalar, [value]);
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    return writeRList(Object.entries(value), depth);
  }
  return 'NULL';
}

/**
 * The JavaScript value of what R shared, from its tagged description, or `undefined` for a value only
 * R can use, such as a function or a model. A vector of one value is that value, as `x <- 3` reads as
 * `3`, a data frame is its rows, and a missing value is `null`.
 */
export function readRValue(node: RJsNode, depth = 0): {readonly value: unknown} | undefined {
  const members = readMembers(node);
  switch (readText(members.get('t'))) {
    case 'null':
      return {value: null};
    case 'table':
      return {value: readTable(members)};
    case 'named':
      return readNamed(members);
    case 'object':
      return depth > MAX_DEPTH ? undefined : {value: readObject(members, depth)};
    case 'array':
      return depth > MAX_DEPTH ? undefined : {value: readArray(members, depth)};
    case 'r':
    case undefined:
      return undefined;
    default:
      return readVector(members, 'scalar');
  }
}

/** A list's members by name, as `toJs` gives a named R list. */
export function readMembers(node: RJsNode): ReadonlyMap<string, RJsNode> {
  const names = node.names ?? [];
  return new Map(names.map((name, index) => [name, (node.values?.[index] ?? {type: 'null'}) as RJsNode]));
}

/** A vector: one value when it holds one and `shape` is `scalar`, else an array. */
function readVector(
  members: ReadonlyMap<string, RJsNode>,
  shape: 'scalar' | 'column'
): {readonly value: unknown} | undefined {
  const kind = readText(members.get('t'));
  if (kind === undefined || !['num', 'lgl', 'chr', 'date', 'time', 'factor'].includes(kind)) {
    return undefined;
  }
  const values = (members.get('v')?.values ?? []).map(item => convertVectorValue(kind, item));
  return shape === 'scalar' && values.length === 1 ? {value: values[0]} : {value: values};
}

function convertVectorValue(kind: string, item: unknown): unknown {
  if (item === null || item === undefined) {
    return null;
  }
  return (kind === 'date' || kind === 'time') && typeof item === 'string' ? new Date(item) : item;
}

/** A data frame as rows, one object per row. A column only R can read is left out. */
function readTable(members: ReadonlyMap<string, RJsNode>): readonly Readonly<Record<string, unknown>>[] {
  const names = readStrings(members.get('names'));
  const columns = (members.get('columns')?.values ?? []).map(column =>
    readVector(readMembers(column as RJsNode), 'column')
  );
  const kept = names.flatMap((name, index) => {
    const column = columns[index];
    return column === undefined ? [] : [{name, values: column.value as readonly unknown[]}];
  });
  const rowCount = kept[0]?.values.length ?? 0;
  return Array.from({length: rowCount}, (_, row) =>
    Object.fromEntries(kept.map(column => [column.name, column.values[row]]))
  );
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
function readObject(members: ReadonlyMap<string, RJsNode>, depth: number): Readonly<Record<string, unknown>> {
  const names = readStrings(members.get('names'));
  const entries = (members.get('values')?.values ?? []).flatMap((member, index) => {
    const read = readRValue(member as RJsNode, depth + 1);
    const name = names[index];
    return read === undefined || name === undefined ? [] : [[name, read.value] as const];
  });
  return Object.fromEntries(entries);
}

/** A list without names, as an array of its members. A member only R can read is left out. */
function readArray(members: ReadonlyMap<string, RJsNode>, depth: number): readonly unknown[] {
  return (members.get('values')?.values ?? []).flatMap(member => {
    const read = readRValue(member as RJsNode, depth + 1);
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

function computeScalarKind(value: unknown): ScalarKind | undefined {
  if (typeof value === 'number' || typeof value === 'bigint') {
    return 'number';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'string') {
    return 'string';
  }
  return value instanceof Date ? 'date' : undefined;
}

/**
 * An array as R builds it: a vector when its values share one scalar kind, with `null` as `NA`, a
 * data frame when they are rows of plain objects with the same keys, and a list otherwise.
 */
function writeRArray(values: readonly unknown[], depth: number): string {
  const present = values.filter(value => value !== null && value !== undefined);
  const kinds = new Set(present.map(computeScalarKind));
  const [kind] = kinds;
  if (present.length > 0 && kinds.size === 1 && kind !== undefined) {
    return writeRVector(kind, values);
  }
  if (present.length > 0 && present.length === values.length && checkAreRows(present)) {
    return writeRTable(present, depth);
  }
  return `list(${values.map(value => writeRLiteral(value, depth + 1)).join(', ')})`;
}

function writeRVector(kind: ScalarKind, values: readonly unknown[]): string {
  const items = values.map(value =>
    value === null || value === undefined ? 'NA' : writeRScalar(kind, value)
  );
  if (kind === 'date') {
    return `as.POSIXct(c(${items.join(', ')}), format = "%Y-%m-%dT%H:%M:%OSZ", tz = "UTC")`;
  }
  return items.length === 1 ? (items[0] ?? 'NA') : `c(${items.join(', ')})`;
}

function writeRScalar(kind: ScalarKind, value: unknown): string {
  switch (kind) {
    case 'number':
      return writeRNumber(Number(value));
    case 'boolean':
      return value === true ? 'TRUE' : 'FALSE';
    case 'string':
      return writeRString(String(value));
    case 'date':
      return writeRDate(value as Date);
  }
}

/** An invalid date has no moment, so it is missing, as `NA`. */
function writeRDate(date: Date): string {
  return Number.isNaN(date.getTime()) ? 'NA' : writeRString(date.toISOString());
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
function writeRList(entries: readonly (readonly [string, unknown])[], depth: number): string {
  return writeRNamedList(entries.map(([name, member]) => [name, writeRLiteral(member, depth + 1)]));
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

/** Rows of plain objects with the same keys, each value a scalar or missing. */
function checkAreRows(values: readonly unknown[]): values is readonly Readonly<Record<string, unknown>>[] {
  const first = values[0];
  if (typeof first !== 'object' || first === null || Array.isArray(first) || first instanceof Date) {
    return false;
  }
  const keys = Object.keys(first).join(NUL);
  return values.every(
    value =>
      typeof value === 'object' &&
      value !== null &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).join(NUL) === keys &&
      Object.values(value).every(
        member => member === null || member === undefined || computeScalarKind(member) !== undefined
      )
  );
}

/**
 * Rows as a data frame, built as R stores one, so a column may have any name, even `row.names`. A
 * column whose values are of more than one kind is a list column, which keeps each as it is.
 */
function writeRTable(rows: readonly Readonly<Record<string, unknown>>[], depth: number): string {
  const names = Object.keys(rows[0] ?? {});
  const columns = names.map((name): readonly [string, string] => {
    const values = rows.map(row => row[name]);
    const kinds = new Set(
      values.filter(value => value !== null && value !== undefined).map(computeScalarKind)
    );
    const [kind] = kinds;
    if (kinds.size > 1) {
      return [name, `list(${values.map(value => writeRLiteral(value, depth + 1)).join(', ')})`];
    }
    // A column of one value is still a vector, and a column of no values a missing one per row.
    const vector = kind === undefined ? `rep(NA, ${values.length})` : writeRVector(kind, values);
    return [name, vector];
  });
  return writeRNamedList(columns, ['class = "data.frame"', `row.names = c(NA, -${rows.length}L)`]);
}
