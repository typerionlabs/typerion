import type {ResultColumnType} from '@typerionlabs/format';
import {blankSqlStringsAndComments, listSqlParameterMentions} from '@typerionlabs/format/cells';
import {isCalendarDate, isClockTime, markCalendarDate} from '@typerionlabs/format/temporal';

import {readTransportPick} from '#/sandbox/pickTransport.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import type {PickPredicates} from '#/sandbox/sql/pickPredicates.ts';
import {describeTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';

/*
 * Types.
 */

export type InputColumn = {readonly name: string; readonly type: string};
export type ColumnPlan = {
  readonly name: string;
  readonly type: ResultColumnType;
  readonly select: string;
  readonly nested?:
    | 'date'
    | 'datetime'
    | 'time'
    | 'bytes'
    | {readonly array: NonNullable<ColumnPlan['nested']>}
    | {readonly fields: Readonly<Record<string, NonNullable<ColumnPlan['nested']>>>};
};

type SqlValueShape = NonNullable<ColumnPlan['nested']>;

type NumericTypeState = {
  hasValue: boolean;
  needsDouble: boolean;
  integerType: 'BIGINT' | 'HUGEINT';
  hasUnsafeBigint: boolean;
};

/*
 * Constants.
 */

export const TYPE_BY_KIND: Readonly<Record<ResultColumnType, string>> = {
  number: 'DOUBLE',
  text: 'VARCHAR',
  boolean: 'BOOLEAN',
  date: 'DATE',
  datetime: 'TIMESTAMP',
  time: 'TIME',
  bytes: 'BLOB',
  other: 'JSON'
};

const BIGINT_MIN = -(1n << 63n);
const BIGINT_MAX = (1n << 63n) - 1n;
const HUGEINT_MIN = -(1n << 127n);
const HUGEINT_MAX = (1n << 127n) - 1n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_DECIMAL_PRECISION = 38;
const TIMESTAMP_TYPE_PATTERN = /^(?:TIMESTAMP(?:_(?:S|MS|NS))?(?: WITH(?:OUT)? TIME ZONE)?|TIMESTAMPTZ)$/;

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
      const before = blankSqlStringsAndComments(source.slice(0, mention.from));
      const categories = /\bin\s*$/i.test(before) ? readCategoryValues(parameters[mention.name]) : undefined;
      const name = categories === undefined ? mention.name : categoryComparisonName(mention.name, parameters);
      const variable = `getvariable(${quoteSqlText(name)})`;
      const read = computeParameterRead(variable, before, parameters[mention.name]);
      return sql.slice(0, mention.from) + read + sql.slice(mention.to);
    }, source);
}

export function computePickPredicates(
  source: string,
  parameters: Readonly<Record<string, unknown>>
): PickPredicates {
  const bounds = new Map<string, 'start' | 'end'>();
  const categories = new Set<string>();
  for (const mention of listSqlParameterMentions(source)) {
    const pick = readTransportPick(parameters[mention.name]);
    if (readCategoryValues(parameters[mention.name]) !== undefined) {
      categories.add(categoryComparisonName(mention.name, parameters));
    }
    if (
      pick?.kind === 'axis' &&
      pick.part.kind === 'range' &&
      pick.part.open !== undefined &&
      /\bbetween\s*$/i.test(blankSqlStringsAndComments(source.slice(0, mention.from)))
    ) {
      bounds.set(mention.name, pick.part.open);
    }
  }
  return {bounds, categories};
}
export function computeBinding(
  name: string,
  value: unknown
): {readonly expression: string; readonly values: readonly unknown[]} {
  const categories = readCategoryValues(value);
  if (
    categories?.some(item => typeof item === 'number') &&
    categories.some(item => typeof item === 'string')
  ) {
    return {
      expression: `from_json(?, '["JSON"]')`,
      values: [JSON.stringify(categories)]
    };
  }
  value = readSqlPickParameter(value);
  if (value === null || value === undefined) {
    return {expression: 'null', values: []};
  }
  if (Array.isArray(value)) {
    return computeArrayBinding(name, value);
  }
  if (readKind(value) === 'other') {
    throw invalidParameter(name);
  }
  if (value instanceof Date) {
    const type = isCalendarDate(value) ? 'date' : 'timestamp';
    return {expression: `?::${type}`, values: [readBoundValue(value)]};
  }
  if (isClockTime(value)) {
    return {expression: '?::time', values: [value.__typerionTime]};
  }
  if (typeof value === 'bigint') {
    return {expression: `?::${readNumericType([value]).toLowerCase()}`, values: [String(value)]};
  }
  if (value instanceof Uint8Array) {
    return {expression: 'from_hex(?)', values: [readBoundValue(value)]};
  }
  if (typeof value === 'number' && Number.isNaN(value)) {
    return {expression: '?::double', values: ['NaN']};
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
        const value = readBoundValue(readOwnValue(row, column.name));
        if (value === undefined || value === null) {
          return [column.name, null];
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
  if (sqlType === 'DATE') {
    return {name, type: 'date', select: `${column}::varchar as ${column}`};
  }
  if (TIMESTAMP_TYPE_PATTERN.test(sqlType)) {
    return {name, type: 'datetime', select: `epoch_ms(${column}) as ${column}`};
  }
  if (sqlType === 'TIME') {
    return {name, type: 'time', select: `${column}::varchar as ${column}`};
  }
  if (sqlType === 'BOOLEAN') {
    return {name, type: 'boolean', select: column};
  }
  if (sqlType === 'VARCHAR' || sqlType === 'UUID') {
    return {name, type: 'text', select: `${column}::varchar as ${column}`};
  }
  if (sqlType === 'BLOB') {
    return {name, type: 'bytes', select: column};
  }
  const nested = parseSqlValueShape(sqlType);
  const select = `to_json(${column})::varchar as ${column}`;
  return nested === undefined ? {name, type: 'other', select} : {name, type: 'other', select, nested};
}

export function convertSqlRow(row: TableRow, plans: readonly ColumnPlan[]): TableRow {
  return Object.fromEntries(
    plans.map(plan => {
      const value = row[plan.name];
      if (value === null || value === undefined) {
        return [plan.name, null];
      }
      if (plan.type === 'date') {
        return [plan.name, markCalendarDate(new Date(`${readTemporalText(value, plan.name)}T00:00:00.000Z`))];
      }
      if (plan.type === 'datetime') {
        return [plan.name, new Date(Number(value))];
      }
      if (plan.type === 'time') {
        return [plan.name, {__typerionTime: readTemporalText(value, plan.name)}];
      }
      const parsed: unknown = plan.type === 'other' && typeof value === 'string' ? JSON.parse(value) : value;
      return [plan.name, convertSqlNestedValue(parsed, plan.nested)];
    })
  );
}

function computeArrayBinding(name: string, values: readonly unknown[]) {
  const kinds = new Set(values.map(readKind));
  const kind = kinds.values().next().value ?? 'text';
  if (kinds.size > 1 || kind === 'other' || values.some(item => item === null || item === undefined)) {
    throw invalidParameter(name);
  }
  if (kind === 'bytes') {
    return {
      expression: `list_transform(from_json(?, '["VARCHAR"]'), value -> from_hex(value))`,
      values: [JSON.stringify(values.map(readBoundValue))]
    };
  }
  const type = kind === 'number' ? readNumericType(values) : TYPE_BY_KIND[kind];
  return {expression: `from_json(?, '["${type}"]')`, values: [JSON.stringify(values.map(readBoundValue))]};
}
function readTemporalText(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new TypeError(`SQL column \`${name}\` did not return its temporal text.`);
  }
  return value;
}

function parseSqlValueShape(type: string): SqlValueShape | undefined {
  const scalar = readSqlValueKind(type);
  if (scalar !== undefined) {
    return scalar;
  }
  const array = /^(.*)\[\d*\]$/.exec(type);
  if (array !== null) {
    const element = parseSqlValueShape(array[1] ?? '');
    return element === undefined ? undefined : {array: element};
  }
  if (!type.startsWith('STRUCT(') || !type.endsWith(')')) {
    return undefined;
  }
  const fields = Object.fromEntries(
    splitSqlTypeFields(type.slice(7, -1)).flatMap(field => {
      const member = /^("(?:[^"]|"")*"|\S+)\s+([\s\S]+)$/.exec(field.trim());
      if (member === null) {
        return [];
      }
      const raw = member[1] ?? '';
      const name = raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw;
      const shape = parseSqlValueShape(member[2] ?? '');
      return shape === undefined ? [] : [[name, shape]];
    })
  );
  return Object.keys(fields).length === 0 ? undefined : {fields};
}

function readSqlValueKind(type: string): Extract<SqlValueShape, string> | undefined {
  if (type === 'DATE') {
    return 'date';
  }
  if (type === 'TIME') {
    return 'time';
  }
  if (type === 'BLOB') {
    return 'bytes';
  }
  return TIMESTAMP_TYPE_PATTERN.test(type) ? 'datetime' : undefined;
}

/** Quoted names remain tokens, so nested types need no token tree or quote-state allocations. */
function splitSqlTypeFields(source: string): readonly string[] {
  const fields: string[] = [];
  let depth = 0;
  let first = 0;
  const tokens = /"(?:[^"]|"")*"|'(?:[^']|'')*'|\(|\)|\[|\]|,|[^()[\],"']+/g;
  for (const token of source.matchAll(tokens)) {
    const character = token[0];
    if (character === '(' || character === '[') {
      depth += 1;
    } else if (character === ')' || character === ']') {
      depth -= 1;
    } else if (character === ',' && depth === 0) {
      fields.push(source.slice(first, token.index));
      first = token.index + 1;
    }
  }
  return [...fields, source.slice(first)];
}

function convertSqlNestedValue(value: unknown, shape: SqlValueShape | undefined): unknown {
  if (value === null || shape === undefined) {
    return value;
  }
  if (typeof shape === 'string') {
    return readSqlNestedValue(readTemporalText(value, 'nested temporal value'), shape);
  }
  if ('array' in shape && Array.isArray(value)) {
    return value.map(member => convertSqlNestedValue(member, shape.array));
  }
  if ('fields' in shape && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([name, member]) => [
        name,
        convertSqlNestedValue(member, Object.hasOwn(shape.fields, name) ? shape.fields[name] : undefined)
      ])
    );
  }
  throw new TypeError('SQL returned a temporal container that does not match its declared type.');
}

function readSqlNestedValue(text: string, kind: Extract<SqlValueShape, string>): unknown {
  if (kind === 'bytes') {
    const decoded = text.replace(/\\x([0-9a-f]{2})/gi, (_escape, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
    return Uint8Array.from(decoded, character => character.charCodeAt(0));
  }
  if (kind === 'date') {
    return markCalendarDate(new Date(`${text}T00:00:00.000Z`));
  }
  if (kind === 'time') {
    return {__typerionTime: text};
  }
  const iso = text.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

function readCategoryValues(value: unknown): readonly (number | string)[] | undefined {
  const data = readTransportPick(value);
  if (data?.kind !== 'axis' || data.axis?.kind !== 'category') {
    return undefined;
  }
  const pick = revivePickData(data);
  if (!('categories' in pick) || pick.categories === undefined) {
    return undefined;
  }
  return pick.categories;
}

export function computeCategoryComparisonBinding(value: unknown):
  | {
      readonly expression: string;
      readonly values: readonly unknown[];
    }
  | undefined {
  const raw = readCategoryValues(value);
  if (raw === undefined) {
    return undefined;
  }
  const categories = [...new Set(raw.map(String))];
  const numeric: string[] = [];
  const decimalKeys = new Set<string>();
  for (const key of categories) {
    addCategoryComparisonKey(key, numeric, decimalKeys);
  }
  return {
    expression: `list_concat(
      list_transform(from_json(?, '["VARCHAR"]'), item -> to_json(item)),
      list_transform(from_json(?, '["VARCHAR"]'), item -> item::JSON),
      list_transform(from_json(?, '["DOUBLE"]'), item -> to_json(item))
    )`,
    values: [JSON.stringify(categories), JSON.stringify([...decimalKeys]), JSON.stringify(numeric)]
  };
}

/** @sideEffect Adds numeric and JSON comparison keys. */
function addCategoryComparisonKey(key: string, numeric: string[], decimalKeys: Set<string>): void {
  const number = Number(key);
  const isCanonicalNumber = Number.isFinite(number) && String(number) === key;
  if (isCanonicalNumber) {
    numeric.push(key);
  }
  const isCanonicalInteger = checkIsHugeintKey(key);
  if (isCanonicalInteger) {
    decimalKeys.add(key);
  }
  if (isCanonicalNumber || isCanonicalInteger) {
    for (const spelling of decimalSpellings(key)) {
      decimalKeys.add(spelling);
    }
  }
  if (key === 'true' || key === 'false') {
    decimalKeys.add(key);
  }
}

function checkIsHugeintKey(key: string): boolean {
  if (!/^-?(?:0|[1-9]\d*)$/.test(key)) {
    return false;
  }
  const integer = BigInt(key);
  return integer >= HUGEINT_MIN && integer <= HUGEINT_MAX && String(integer) === key;
}

function decimalSpellings(key: string): readonly string[] {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(key);
  if (match === null) {
    return [];
  }
  const [, sign, whole, fraction = '', exponent = '0'] = match;
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  if (point > MAX_DECIMAL_PRECISION || point < -MAX_DECIMAL_PRECISION) {
    return [];
  }
  const integer = (point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0')).replace(/^0+(?=\d)/, '');
  const fractional = (point < 0 ? '0'.repeat(-point) + digits : digits.slice(point)).replace(/0+$/, '');
  const integerDigits = integer === '0' ? 0 : integer.length;
  const maxScale = MAX_DECIMAL_PRECISION - integerDigits;
  if (fractional.length > maxScale) {
    return [];
  }
  return Array.from({length: maxScale - fractional.length + 1}, (_, offset) => {
    const scale = fractional.length + offset;
    return `${sign}${integer}${scale === 0 ? '' : `.${fractional.padEnd(scale, '0')}`}`;
  });
}

export function categoryComparisonName(name: string, parameters: Readonly<Record<string, unknown>>): string {
  const names = Object.keys(parameters);
  const index = names.indexOf(name);
  const publicNames = new Set(names.map(key => key.toLowerCase()));
  const prefix = `__typerion_chart_categories_${index}_`;
  let suffix = 0;
  while (publicNames.has(`${prefix}${suffix}`)) {
    suffix += 1;
  }
  return `${prefix}${suffix}`;
}

function readSqlPickParameter(value: unknown): unknown {
  const data = readTransportPick(value);
  if (data === undefined) {
    return value;
  }
  if (data.kind === 'point') {
    return data.isPicked ? data.x : null;
  }
  if (data.kind !== 'axis') {
    return value;
  }
  const pick = revivePickData(data);
  if ('range' in pick) {
    return pick.range ?? pick.categories ?? null;
  }
  return value;
}

function computeParameterRead(variable: string, before: string, value: unknown): string {
  value = readSqlPickParameter(value);
  if (/\bin\s*$/i.test(before)) {
    return Array.isArray(value) ? `(select unnest(${variable}))` : `(${variable})`;
  }
  if (Array.isArray(value) && /\bbetween\s*$/i.test(before)) {
    return `${variable}[1] and ${variable}[2]`;
  }
  return variable;
}

function invalidParameter(name: string): Error {
  return new TypeError(
    `\`$${name}\` isn't a SQL parameter. Use a number, text, boolean, date, or a list of one kind.`
  );
}

function readKind(value: unknown): ResultColumnType {
  switch (typeof value) {
    case 'bigint':
      return 'number';
    case 'number':
      return Number.isFinite(value) || Number.isNaN(value) ? 'number' : 'other';
    case 'string':
      return 'text';
    case 'boolean':
      return 'boolean';
    case 'object':
      return readTemporalKind(value);
    default:
      return 'other';
  }
}

function readTemporalKind(value: unknown): ResultColumnType {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return isCalendarDate(value) ? 'date' : 'datetime';
  }
  if (value instanceof Uint8Array) {
    return 'bytes';
  }
  return isClockTime(value) ? 'time' : 'other';
}

function readBoundValue(value: unknown): unknown {
  if (value instanceof Date) {
    const iso = value.toISOString();
    return isCalendarDate(value) ? iso.slice(0, 10) : iso;
  }
  if (isClockTime(value)) {
    return value.__typerionTime;
  }
  if (value instanceof Uint8Array) {
    return Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  if (typeof value === 'number' && Number.isNaN(value)) {
    return 'NaN';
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
