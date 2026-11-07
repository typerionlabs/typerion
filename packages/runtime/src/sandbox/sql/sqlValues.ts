import type {ResultColumnType} from '@typerionlabs/format';
import {blankSqlStringsAndComments, listSqlParameterMentions} from '@typerionlabs/format/cells';

import {describeTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';

/*
 * Types.
 */

export type InputColumn = {readonly name: string; readonly type: string};
export type ColumnPlan = {readonly name: string; readonly type: ResultColumnType; readonly select: string};

type NumericTypeState = {
  hasValue: boolean;
  needsDouble: boolean;
  integerType: 'BIGINT' | 'HUGEINT';
  hasUnsafeBigint: boolean;
};

/*
 * Constants.
 */

const TYPE_BY_KIND: Readonly<Record<ResultColumnType, string>> = {
  number: 'DOUBLE',
  text: 'VARCHAR',
  boolean: 'BOOLEAN',
  date: 'TIMESTAMP',
  other: 'JSON'
};

const BIGINT_MIN = -(1n << 63n);
const BIGINT_MAX = (1n << 63n) - 1n;
const HUGEINT_MIN = -(1n << 127n);
const HUGEINT_MAX = (1n << 127n) - 1n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/*
 * Helpers.
 */

export function quoteSql(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function quoteSqlText(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** Uses the format's mentions so quoted text and comments never become bindings. */
export function rewriteSqlParameters(source: string, parameters: Readonly<Record<string, unknown>>): string {
  return listSqlParameterMentions(source)
    .toReversed()
    .reduce((sql, mention) => {
      if (!Object.hasOwn(parameters, mention.name)) {
        throw new Error(`SQL parameter \`$${mention.name}\` has no value. Run its source cell first.`);
      }
      const variable = `getvariable(${quoteSqlText(mention.name)})`;
      const before = blankSqlStringsAndComments(source.slice(0, mention.from));
      const read = computeParameterRead(variable, before, parameters[mention.name]);
      return sql.slice(0, mention.from) + read + sql.slice(mention.to);
    }, source);
}

export function computeBinding(
  name: string,
  value: unknown
): {readonly expression: string; readonly values: readonly unknown[]} {
  if (value === null || value === undefined) {
    return {expression: 'null', values: []};
  }
  if (Array.isArray(value)) {
    const kinds = new Set(value.map(readKind));
    const kind = kinds.values().next().value ?? 'text';
    if (kinds.size > 1 || kind === 'other' || value.some(item => item === null || item === undefined)) {
      throw invalidParameter(name);
    }
    const type = kind === 'number' ? readNumericType(value) : TYPE_BY_KIND[kind];
    const items = value.map(readBoundValue);
    return {expression: `from_json(?, '["${type}"]')`, values: [JSON.stringify(items)]};
  }
  if (readKind(value) === 'other') {
    throw invalidParameter(name);
  }
  if (value instanceof Date) {
    return {expression: '?::timestamp', values: [value.toISOString()]};
  }
  if (typeof value === 'bigint') {
    return {expression: `?::${readNumericType([value]).toLowerCase()}`, values: [String(value)]};
  }
  return {expression: '?', values: [value]};
}

export function readInputColumns(rows: readonly TableRow[], name: string): readonly InputColumn[] {
  const columns = describeTableColumns(rows);
  if (columns === undefined) {
    throw new Error(`\`${name}\` has no rows or declared columns. Run its source cell with data first.`);
  }
  return columns.map(column => ({
    name: column.name,
    type:
      column.type === 'number'
        ? readNumericType(readColumnValues(rows, column.name))
        : TYPE_BY_KIND[column.type]
  }));
}

export function toInputRows(rows: readonly TableRow[], columns: readonly InputColumn[]): readonly TableRow[] {
  return rows.map(row =>
    Object.fromEntries(
      columns.map(column => {
        const value = readOwnValue(row, column.name);
        if (value === undefined || value === null) {
          return [column.name, null];
        }
        if (value instanceof Date) {
          return [column.name, value.toISOString()];
        }
        if (typeof value === 'bigint') {
          return [column.name, String(value)];
        }
        if (column.type === 'VARCHAR' && typeof value !== 'string') {
          return [column.name, writeInputText(value)];
        }
        return [column.name, value];
      })
    )
  );
}

export function planSqlColumn(name: string, sqlType: string): ColumnPlan {
  const column = quoteSql(name);
  if (/^(?:U?(?:TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL\b.*)$/.test(sqlType)) {
    return {name, type: 'number', select: `${column}::double as ${column}`};
  }
  if (/^(DATE|TIMESTAMP(?:_(?:S|MS|NS))?\b.*)$/.test(sqlType)) {
    return {name, type: 'date', select: `epoch_ms(${column}::timestamp) as ${column}`};
  }
  if (sqlType === 'BOOLEAN') {
    return {name, type: 'boolean', select: column};
  }
  if (sqlType === 'VARCHAR' || sqlType === 'UUID') {
    return {name, type: 'text', select: `${column}::varchar as ${column}`};
  }
  return {name, type: 'other', select: `to_json(${column})::varchar as ${column}`};
}

export function convertSqlRow(row: TableRow, plans: readonly ColumnPlan[]): TableRow {
  return Object.fromEntries(
    plans.map(plan => {
      const value = row[plan.name];
      if (value === null || value === undefined) {
        return [plan.name, undefined];
      }
      if (plan.type === 'date') {
        return [plan.name, new Date(Number(value))];
      }
      return [plan.name, plan.type === 'other' && typeof value === 'string' ? JSON.parse(value) : value];
    })
  );
}

function computeParameterRead(variable: string, before: string, value: unknown): string {
  if (/\bin\s*$/i.test(before)) {
    return Array.isArray(value) ? `(select unnest(${variable}))` : `(${variable})`;
  }
  return Array.isArray(value) && /\bbetween\s*$/i.test(before)
    ? `${variable}[1] and ${variable}[2]`
    : variable;
}

function invalidParameter(name: string): Error {
  return new TypeError(
    `\`$${name}\` isn't a SQL parameter. Use a number, text, boolean, date, or a list of one kind.`
  );
}

function readKind(value: unknown): ResultColumnType {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return 'date';
  }
  switch (typeof value) {
    case 'bigint':
      return 'number';
    case 'number':
      return Number.isFinite(value) ? 'number' : 'other';
    case 'string':
      return 'text';
    case 'boolean':
      return 'boolean';
    default:
      return 'other';
  }
}

function readBoundValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === 'bigint' ? String(value) : value;
}

function* readColumnValues(rows: readonly TableRow[], name: string): Iterable<unknown> {
  for (const row of rows) {
    yield readOwnValue(row, name);
  }
}

/** Integer inputs retain exact SQL arithmetic independently of the numeric result conversion. */
function readNumericType(values: Iterable<unknown>): string {
  const state: NumericTypeState = {
    hasValue: false,
    needsDouble: false,
    integerType: 'BIGINT',
    hasUnsafeBigint: false
  };
  for (const value of values) {
    if (value === undefined || value === null) {
      continue;
    }
    state.hasValue = true;
    includeNumericStorage(state, readNumericInteger(value, state));
  }
  return readNumericStorage(state);
}

/** @sideEffect Records whether exact bigint input can coexist with DOUBLE values. */
function readNumericInteger(value: unknown, state: NumericTypeState): bigint | undefined {
  if (typeof value === 'bigint') {
    return readExactInteger(value, state);
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return undefined;
  }
  return readSupportedInteger(value);
}

/** @sideEffect Retains bigint precision requirements for the final column-wide decision. */
function readExactInteger(value: bigint, state: NumericTypeState): bigint | undefined {
  state.hasUnsafeBigint ||= value < -MAX_SAFE_BIGINT || value > MAX_SAFE_BIGINT;
  return readSupportedInteger(value);
}

function readSupportedInteger(value: number | bigint): bigint | undefined {
  const integer = BigInt(value);
  if (integer >= HUGEINT_MIN && integer <= HUGEINT_MAX) {
    return integer;
  }
  if (typeof value === 'bigint') {
    throw new RangeError('This SQL integer is outside the supported signed 128-bit HUGEINT range.');
  }
  return undefined;
}

/** @sideEffect Widens integer storage without allowing DOUBLE to erase bigint precision requirements. */
function includeNumericStorage(state: NumericTypeState, integer: bigint | undefined): void {
  if (integer === undefined) {
    state.needsDouble = true;
    return;
  }
  if (integer < BIGINT_MIN || integer > BIGINT_MAX) {
    state.integerType = 'HUGEINT';
  }
}

function readNumericStorage(state: NumericTypeState): string {
  if (state.needsDouble || !state.hasValue) {
    if (state.hasUnsafeBigint) {
      throw new TypeError(
        'This SQL numeric input mixes an exact bigint with values that require DOUBLE. Keep integer identifiers separate from fractional values.'
      );
    }
    return 'DOUBLE';
  }
  return state.integerType;
}

function readOwnValue(row: TableRow, name: string): unknown {
  return Object.hasOwn(row, name) ? row[name] : undefined;
}

/** Direct TypeScript rows can contain functions and symbols, which retain native String coercion. */
function writeInputText(value: unknown): string | undefined {
  switch (typeof value) {
    case 'object':
      return JSON.stringify(value);
    case 'string':
    case 'number':
    case 'boolean':
    case 'bigint':
    case 'symbol':
    case 'undefined':
    case 'function':
      return String(value);
  }
}
