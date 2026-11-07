import type {DataCell, DataColumnType} from '@typerionlabs/format';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

type ValueKind = 'blank' | DataColumnType;

type CsvField = {readonly value: string; readonly from: number; readonly to: number};

type CsvRecord = readonly CsvField[];

type ColumnRole = 'key' | 'set' | 'plain';

type DataColumn = {
  readonly name: string;
  readonly index: number;
  readonly type: DataColumnType;
  readonly role: ColumnRole;
  readonly hasBlank: boolean;
  readonly typeName: string | undefined;
  /** False for a header that can't be a property, whose column the module leaves out. */
  readonly isValid: boolean;
};

type DataIssue = SourceProblem & {
  readonly misfitAt: string | undefined;
};

type DataTable = {
  readonly header: CsvRecord;
  readonly rows: readonly CsvRecord[];
  readonly columns: readonly DataColumn[];
  readonly issues: readonly DataIssue[];
};

/*
 * Constants.
 */

const NUMBER_PATTERN = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date-time without a zone (`Z` or an offset) names no moment, so it isn't a date. */
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A column name is a property every language can name without quotes. */
const COLUMN_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const DIGIT_START_PATTERN = /^\d/;

const CHECKBOX_WORDS: ReadonlyMap<string, boolean> = new Map([
  ['true', true],
  ['false', false],
  ['yes', true],
  ['no', false],
  ['y', true],
  ['n', false],
  ['1', true],
  ['0', false],
  ['✓', true],
  ['✗', false],
  ['checked', true],
  ['unchecked', false]
]);

const QUOTE = '"';

const DATE_ONLY_LENGTH = 10;

const DELIMITER = ',';

/** At 2,000 rows in one literal TypeScript gives up with "a union type that is too complex to represent". */
const ROWS_PER_PART = 500;

const ROW_TYPE = 'Row';

const ROWS_EXPORT = 'rows';

/** A key column has no limit, since its union is what catches a misspelled key. */
const MAX_SET_VALUES = 20;

const RESERVED_TYPE_NAMES: ReadonlySet<string> = new Set([ROW_TYPE, 'Date', 'Readonly', 'Record']);

/** Fits any type, so the module still checks. The value's own error stops the cell from running. */
const MISFIT_VALUE = 'undefined!';

const TS_TYPE_BY_DATA_TYPE: Readonly<Record<DataColumnType, string>> = {
  number: 'number',
  text: 'string',
  boolean: 'boolean',
  date: 'Date'
};

const KIND_PLURALS: Readonly<Record<DataColumnType, string>> = {
  number: 'numbers',
  text: 'texts',
  boolean: 'checkbox values',
  date: 'dates'
};

const MISFIT_PHRASES: Readonly<Record<DataColumnType, string>> = {
  number: 'a number',
  text: 'text',
  boolean: 'a checkbox value',
  date: 'a date'
};

/** Text wins a tie, so nothing is guessed. */
const KIND_ORDER: readonly DataColumnType[] = ['text', 'number', 'date', 'boolean'];

/** Every annotation is written out, so a hover reads `Row`, not the object type behind it. */
export function compileDataCell(cell: DataCell): {
  readonly typescript: string;
  readonly problems: readonly SourceProblem[];
} {
  const table = readDataTable(cell);
  const misfits = new Set(
    table.issues.flatMap(issue => (issue.misfitAt === undefined ? [] : [issue.misfitAt]))
  );
  const included = table.columns.filter(column => column.isValid);
  const columnTypes = included.map(column => ({
    name: column.name,
    type: column.type,
    hasBlank: column.hasBlank
  }));
  const key = included.find(column => column.role === 'key');
  const valuesByColumn = new Map(
    included
      .filter(column => column.typeName !== undefined)
      .map(column => [column, listDistinctValues(table, column)] as const)
  );
  const unionTypes = [...valuesByColumn].map(([column, values]) => {
    const kind = column.role === 'key' ? 'key column' : 'fixed-set column';
    const union = values.length === 0 ? 'never' : values.map(value => JSON.stringify(value)).join(' | ');
    return `/** A value of the ${kind} \`${column.name}\`. */\nexport type ${column.typeName} = ${union};\n`;
  });
  const fields = included.map(column => {
    // A blank key is the author's error, so a key's type stays its union. A blank checkbox is unchecked.
    const isOptional = column.hasBlank && column.role !== 'key' && column.type !== 'boolean';
    const blank = isOptional ? ' | undefined' : '';
    return `readonly ${column.name}: ${computeFieldType(column, valuesByColumn.get(column))}${blank}`;
  });
  const keyed =
    key?.typeName === undefined
      ? ''
      : `/** Each row by its \`${key.name}\`. */\nexport const by${key.typeName} = Object.fromEntries(${ROWS_EXPORT}.map((row): readonly [string, ${ROW_TYPE}] => [row.${key.name}, row])) as Readonly<Record<${key.typeName}, ${ROW_TYPE}>>;\n`;
  const typescript = [
    "import {table} from 'typerion:view';\n",
    ...unionTypes,
    `export type ${ROW_TYPE} = {${fields.join('; ')}};\n`,
    writeRowsExport(table, included, misfits),
    `Object.defineProperty(${ROWS_EXPORT}, 'columnTypes', {value: ${JSON.stringify(columnTypes)}});\n`,
    keyed,
    `table(${ROWS_EXPORT});\n`
  ].join('');
  return {typescript, problems: table.issues.map(({misfitAt: _misfitAt, ...problem}) => problem)};
}

/*
 * Helpers.
 */

/**
 * A declaration per row checks slowly and one array of thousands
 * is too large a union, so a long table comes in parts.
 */
function writeRowsExport(
  table: DataTable,
  included: readonly DataColumn[],
  misfits: ReadonlySet<string>
): string {
  const exportStart = `/** Every row, in order. */\nexport const ${ROWS_EXPORT}: readonly ${ROW_TYPE}[] = `;
  if (table.rows.length === 0) {
    return `${exportStart}[];\n`;
  }
  const partCount = Math.ceil(table.rows.length / ROWS_PER_PART);
  const parts = Array.from({length: partCount}, (_, index) => {
    const first = index * ROWS_PER_PART;
    return writeRows(table.rows.slice(first, first + ROWS_PER_PART), first, included, misfits);
  });
  if (partCount === 1) {
    return `${exportStart}${parts[0] ?? ''}`;
  }
  const declarations = parts.map((part, index) => `const part${index}: readonly ${ROW_TYPE}[] = ${part}`);
  const spread = parts.map((_, index) => `...part${index}`).join(', ');
  return `${declarations.join('')}${exportStart}[${spread}];\n`;
}

function writeRows(
  rows: readonly CsvRecord[],
  firstIndex: number,
  included: readonly DataColumn[],
  misfits: ReadonlySet<string>
): string {
  const propertyNames = included.map(column => JSON.stringify(column.name));
  const literals = rows.map((row, offset) => {
    const entries = included.map((column, index) => {
      const field = row[column.index];
      const isMisfit = field === undefined || misfits.has(computeFieldKey(firstIndex + offset, column.index));
      return `[${propertyNames[index]}]: ${isMisfit ? MISFIT_VALUE : writeValue(field.value, column.type)}`;
    });
    return `  {${entries.join(', ')}}`;
  });
  return `[\n${literals.join(',\n')}\n];\n`;
}

function readDataTable(cell: DataCell): DataTable {
  const parsed = parseCsv(cell.source);
  const [header = [], ...rows] = parsed.records;
  const takenTypeNames = new Set<string>();
  const seenNames = new Set<string>();
  const headerIssues: DataIssue[] = [];
  const columns = header.map((field, index): DataColumn => {
    const role = readColumnRole(field.value, cell);
    const values = rows.map(row => row[index]?.value ?? '');
    const override = cell.types.find(entry => entry.name === field.value)?.type;
    const headerProblem = checkHeader(field.value, seenNames, role, takenTypeNames);
    seenNames.add(field.value);
    const at = {from: field.from, to: field.to};
    if (headerProblem === undefined) {
      headerIssues.push(...checkRoleFits(cell.name, field.value, role, values, override, at));
    } else {
      headerIssues.push(computeIssue(cell.name, at, 'error', 'data-header', headerProblem));
    }
    const typeName = role === 'plain' ? undefined : computeColumnTypeName(field.value);
    if (typeName !== undefined) {
      takenTypeNames.add(typeName);
    }
    return {
      name: field.value,
      index,
      // A key or a fixed set is its values' union, so its values stay text whatever they look like.
      type: role === 'plain' ? (override ?? inferColumnType(values)) : 'text',
      role,
      hasBlank: values.some(value => value === ''),
      typeName,
      isValid: headerProblem === undefined
    };
  });
  const issues = [
    ...(parsed.problem === undefined
      ? []
      : [computeIssue(cell.name, parsed.problem, 'error', 'data-shape', parsed.problem.message)]),
    ...headerIssues,
    ...checkAttributes(cell, header),
    ...checkRows(cell.name, header, rows),
    ...columns.flatMap(column => checkColumn(cell.name, column, rows))
  ];
  return {
    header,
    rows,
    columns,
    issues: issues.toSorted((left, right) => (left.span?.from ?? -1) - (right.span?.from ?? -1))
  };
}

/** Reads RFC 4180 CSV with LF line endings. A quote inside an unquoted field is kept as it is. */
function parseCsv(text: string): {
  readonly records: readonly CsvRecord[];
  readonly problem: {readonly from: number; readonly to: number; readonly message: string} | undefined;
} {
  const records: CsvRecord[] = [];
  if (text === '') {
    return {records, problem: undefined};
  }
  let fields: CsvField[] = [];
  let index = 0;
  for (;;) {
    const field = readField(text, index);
    if (field === undefined) {
      const problem = {from: index, to: text.length, message: 'A quoted value has no closing quote.'};
      return {records, problem};
    }
    fields.push(field);
    index = field.to + 1;
    if (text[field.to] === DELIMITER) {
      continue;
    }
    records.push(fields);
    fields = [];
    // One final line break ends the last record, rather than starting an empty one.
    if (field.to >= text.length - 1) {
      return {records, problem: undefined};
    }
  }
}

function readField(text: string, from: number): CsvField | undefined {
  const quoted = text[from] === QUOTE ? readQuoted(text, from + 1) : undefined;
  if (quoted === 'unclosed') {
    return undefined;
  }
  const valueFrom = quoted?.end ?? from;
  const to = findFieldEnd(text, valueFrom);
  return {value: `${quoted?.value ?? ''}${text.slice(valueFrom, to)}`, from, to};
}

function readQuoted(text: string, from: number): {readonly value: string; readonly end: number} | 'unclosed' {
  const parts: string[] = [];
  let index = from;
  for (;;) {
    const close = text.indexOf(QUOTE, index);
    if (close === -1) {
      return 'unclosed';
    }
    parts.push(text.slice(index, close));
    if (text[close + 1] !== QUOTE) {
      return {value: parts.join(QUOTE), end: close + 1};
    }
    index = close + 2;
  }
}

function findFieldEnd(text: string, from: number): number {
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === DELIMITER || text[index] === '\n') {
      return index;
    }
  }
  return text.length;
}

function readValueKind(value: string): ValueKind {
  if (value === '') {
    return 'blank';
  }
  if (NUMBER_PATTERN.test(value)) {
    return 'number';
  }
  if (CHECKBOX_WORDS.has(value.toLowerCase())) {
    return 'boolean';
  }
  return readDate(value) === undefined ? 'text' : 'date';
}

function checkFitsType(value: string, type: DataColumnType): boolean {
  if (type === 'boolean') {
    return value === '' || CHECKBOX_WORDS.has(value.toLowerCase());
  }
  const kind = readValueKind(value);
  return kind === 'blank' || kind === type;
}

function readDate(value: string): Date | undefined {
  const parts = DATE_PATTERN.exec(value) ?? DATE_TIME_PATTERN.exec(value);
  if (parts === null) {
    return undefined;
  }
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  const isRealDay =
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day;
  const moment = new Date(parts[0].length === DATE_ONLY_LENGTH ? Date.UTC(year, month - 1, day) : value);
  return isRealDay && !Number.isNaN(moment.getTime()) ? moment : undefined;
}

function computeColumnTypeName(column: string): string {
  return column
    .split('_')
    .filter(part => part !== '')
    .map(part => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
    .join('');
}

function inferColumnType(values: readonly string[]): DataColumnType {
  const counts = new Map<DataColumnType, number>();
  for (const value of values) {
    const kind = readValueKind(value);
    if (kind !== 'blank') {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
  }
  const most = Math.max(0, ...counts.values());
  return KIND_ORDER.find(kind => most > 0 && counts.get(kind) === most) ?? 'text';
}

function readColumnRole(name: string, cell: DataCell): ColumnRole {
  if (cell.key === name) {
    return 'key';
  }
  return cell.set.includes(name) ? 'set' : 'plain';
}

function checkHeader(
  name: string,
  seenNames: ReadonlySet<string>,
  role: ColumnRole,
  takenTypeNames: ReadonlySet<string>
): string | undefined {
  if (name === '') {
    return 'This column needs a name.';
  }
  if (!COLUMN_NAME_PATTERN.test(name)) {
    return `Column \`${name}\` needs a name of letters, digits and underscores, starting with a letter or underscore.`;
  }
  if (seenNames.has(name)) {
    return `Another column is named \`${name}\`.`;
  }
  if (role === 'plain') {
    return undefined;
  }
  return checkTypeName(name, computeColumnTypeName(name), takenTypeNames);
}

/** Why a key or fixed-set column's values can't be named as a type, or `undefined` when they can. */
function checkTypeName(
  name: string,
  typeName: string,
  takenTypeNames: ReadonlySet<string>
): string | undefined {
  if (typeName === '') {
    return `Column \`${name}\` needs a letter in its name to be a key or fixed set.`;
  }
  if (DIGIT_START_PATTERN.test(typeName)) {
    return `Column \`${name}\` can’t be a key or fixed set: its type would be named \`${typeName}\`, and a type's name can't start with a digit.`;
  }
  if (RESERVED_TYPE_NAMES.has(typeName) || takenTypeNames.has(typeName)) {
    return `Column \`${name}\` can’t be a key or fixed set: its type would be named \`${typeName}\`, which is taken.`;
  }
  return undefined;
}

function checkRoleFits(
  cellName: string,
  name: string,
  role: ColumnRole,
  values: readonly string[],
  override: DataColumnType | undefined,
  at: {readonly from: number; readonly to: number}
): readonly DataIssue[] {
  if (role === 'plain') {
    return [];
  }
  const distinctCount = new Set(values.filter(value => value !== '')).size;
  const setIssue =
    role === 'set' && distinctCount > MAX_SET_VALUES
      ? [
          computeIssue(
            cellName,
            at,
            'warning',
            'data-header',
            `Column \`${name}\` holds ${distinctCount} different values, more than a fixed set usually has. Its header menu makes it a text column.`
          )
        ]
      : [];
  if (override === undefined || override === 'text') {
    return setIssue;
  }
  const kind = role === 'key' ? 'key' : 'fixed-set';
  const message = `Column \`${name}\` is a ${kind} column, so it stays text and can't be typed \`${override}\`. Leave it out of \`types=\`, or out of \`${role}=\`.`;
  return [...setIssue, computeIssue(cellName, at, 'error', 'data-header', message)];
}

function checkAttributes(cell: DataCell, header: CsvRecord): readonly DataIssue[] {
  const names = new Set(header.map(field => field.value));
  const named = [
    ...(cell.key === undefined ? [] : [{attribute: 'key', column: cell.key}]),
    ...cell.set.map(column => ({attribute: 'set', column})),
    ...cell.types.map(entry => ({attribute: 'types', column: entry.name}))
  ];
  return named
    .filter(({column}) => !names.has(column))
    .map(({attribute, column}) =>
      computeIssue(
        cell.name,
        undefined,
        'error',
        'data-unknown-column',
        `\`${attribute}=\` names \`${column}\`, which isn't a column. Name a column from the header.`
      )
    );
}

function checkRows(cellName: string, header: CsvRecord, rows: readonly CsvRecord[]): readonly DataIssue[] {
  return rows.flatMap((row, rowIndex): readonly DataIssue[] => {
    if (row.length === header.length) {
      return [];
    }
    const span = {from: row[0]?.from ?? 0, to: row.at(-1)?.to ?? 0};
    const values = row.length === 1 ? 'value' : 'values';
    const message = `Row ${rowIndex + 1} has ${row.length} ${values}, and the header has ${header.length}.`;
    return [computeIssue(cellName, span, 'error', 'data-shape', message)];
  });
}

function checkColumn(cellName: string, column: DataColumn, rows: readonly CsvRecord[]): readonly DataIssue[] {
  const seenKeys = new Set<string>();
  return rows.flatMap((row, rowIndex): readonly DataIssue[] => {
    const field = row[column.index];
    if (field === undefined || column.role === 'set') {
      return [];
    }
    const at = {from: field.from, to: field.to};
    if (column.role === 'key') {
      const message = describeKeyProblem(field.value, column.name, seenKeys);
      seenKeys.add(field.value);
      if (message === undefined) {
        return [];
      }
      // A key the union leaves out is written as a misfit, so the keyed rows still check.
      return [
        {
          ...computeIssue(cellName, at, 'error', 'data-key', message),
          misfitAt: computeFieldKey(rowIndex, column.index)
        }
      ];
    }
    if (checkFitsType(field.value, column.type)) {
      return [];
    }
    if (column.type === 'text') {
      // Every value fits text, so only one that looks like a number gets here.
      const message = `\`${field.value}\` looks like a number, in text column \`${column.name}\`. It stays text.`;
      return [computeIssue(cellName, at, 'warning', 'data-number-as-text', message)];
    }
    const message = `\`${field.value}\` isn’t ${MISFIT_PHRASES[column.type]}, and column \`${column.name}\` holds ${KIND_PLURALS[column.type]}.`;
    return [
      {
        ...computeIssue(cellName, at, 'error', 'data-misfit', message),
        misfitAt: computeFieldKey(rowIndex, column.index)
      }
    ];
  });
}

function describeKeyProblem(
  value: string,
  column: string,
  seenKeys: ReadonlySet<string>
): string | undefined {
  if (value === '') {
    return `The key column \`${column}\` needs a value in every row.`;
  }
  return seenKeys.has(value)
    ? `\`${value}\` is already a key in column \`${column}\`. Each key is unique.`
    : undefined;
}

function computeIssue(
  cell: string,
  span: SourceProblem['span'],
  severity: SourceProblem['severity'],
  code: string,
  message: string
): DataIssue {
  return {
    cell,
    span: span === undefined ? undefined : {from: span.from, to: span.to},
    severity,
    code,
    message,
    misfitAt: undefined
  };
}

function computeFieldKey(rowIndex: number, columnIndex: number): string {
  return `${rowIndex}:${columnIndex}`;
}

function listDistinctValues(table: DataTable, column: DataColumn): readonly string[] {
  return [...new Set(table.rows.map(row => row[column.index]?.value ?? ''))].filter(value => value !== '');
}

/** A key or set is spelled out as its values, so a hover shows them. */
function computeFieldType(column: DataColumn, values: readonly string[] | undefined): string {
  if (column.typeName === undefined || values === undefined) {
    return TS_TYPE_BY_DATA_TYPE[column.type];
  }
  if (values.length === 0) {
    return column.typeName;
  }
  return values.map(value => JSON.stringify(value)).join(' | ');
}

function writeValue(value: string, type: DataColumnType): string {
  if (type === 'boolean') {
    return String(CHECKBOX_WORDS.get(value.toLowerCase()) ?? false);
  }
  if (value === '') {
    return 'undefined';
  }
  if (type === 'number') {
    return value;
  }
  if (type === 'date') {
    return `new Date(${JSON.stringify(readDate(value)?.toISOString() ?? value)})`;
  }
  return JSON.stringify(value);
}
