import {parseCsv, writeCsvField} from '#/csv.ts';
import type {CsvRecord} from '#/csv.ts';
import {markCalendarDate} from '#/temporal.ts';
import type {DataCell, DataColumnType} from '#/types/notebook.ts';

export {findCsvSyntaxProblem, parseCsv, readCsvHeader} from '#/csv.ts';
export type {CsvRecord} from '#/csv.ts';

/*
 * Types.
 */

export type DataSettings = Pick<DataCell, 'key' | 'set' | 'types'>;

type ValueKind = 'blank' | DataColumnType;

type ColumnRole = DataColumn['role'];

export type DataColumn = {
  readonly name: string;
  readonly index: number;
  readonly type: DataColumnType;
  readonly valueType: DataColumnType | 'datetime';
  readonly inferred: DataColumnType;
  readonly role: 'key' | 'set' | 'plain';
  readonly hasBlank: boolean;
  /** Duplicate headers keep their first column so generated properties stay unique. */
  readonly isValid: boolean;
};

/** What is wrong with a data cell. Stable, since checks report it as a finding's code. */
export type DataIssueCode = (typeof DATA_ISSUE_CODES)[number];

export type DataIssue = {
  readonly cell: string;
  readonly span: {readonly from: number; readonly to: number} | undefined;
  readonly severity: 'error' | 'warning';
  readonly code: DataIssueCode;
  readonly message: string;
  readonly misfitAt: string | undefined;
  readonly row: number | undefined;
  readonly column: number | undefined;
  readonly fixType: DataColumnType | undefined;
};

export type DataTable = {
  readonly header: CsvRecord;
  readonly rows: readonly CsvRecord[];
  readonly columns: readonly DataColumn[];
  readonly issues: readonly DataIssue[];
};

/*
 * Constants.
 */

export const DATA_ISSUE_CODES = [
  'data-header',
  'data-key',
  'data-misfit',
  'data-number-as-text',
  'data-shape',
  'data-temporal-kind',
  'data-unknown-column'
] as const;

const NUMBER_PATTERN = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date-time without a zone (`Z` or an offset) names no moment, so it isn't a date. */
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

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

/** A key column has no limit, since its union is what catches a misspelled key. */
const MAX_SET_VALUES = 20;

export const DATA_KEY_LOOKUP = 'byKey';

const LOOKUP_PREFIX = 'by';

/** A header that is already a name, and a type name derived from one, which `_1` is not. */
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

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

/*
 * Helpers.
 */

/**
 * The lookup a key column names for itself, as `byName` for `name`, or `undefined` when its header
 * names none or names `byKey` itself.
 */
export function computeKeyLookupName(column: string): string | undefined {
  const typeName = computeColumnTypeName(column);
  if (typeName === undefined) {
    return undefined;
  }
  const lookup = `${LOOKUP_PREFIX}${typeName}`;
  return lookup === DATA_KEY_LOOKUP ? undefined : lookup;
}

/** The name a column gives its values, as `StarName` for `star_name`, if its header is a name. */
export function computeColumnTypeName(column: string): string | undefined {
  if (!IDENTIFIER_PATTERN.test(column)) {
    return undefined;
  }
  const typeName = column
    .split('_')
    .filter(part => part !== '')
    .map(part => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join('');
  return IDENTIFIER_PATTERN.test(typeName) ? typeName : undefined;
}

export function readDataTable(cell: DataSettings & Pick<DataCell, 'name' | 'source'>): DataTable {
  const parsed = parseCsv(cell.source);
  const [header = [], ...rows] = parsed.records;
  const seenNames = new Set<string>();
  const headerIssues: DataIssue[] = [];
  const columns = header.map((field, index): DataColumn => {
    const role = readColumnRole(field.value, cell);
    const values = rows.map(row => row[index]?.value ?? '');
    const inferred = inferColumnType(values);
    const override = cell.types.find(entry => entry.name === field.value)?.type;
    const headerProblem = checkRepeatedHeader(field.value, seenNames);
    seenNames.add(field.value);
    const at = {from: field.from, to: field.to};
    if (headerProblem === undefined) {
      headerIssues.push(
        ...checkRoleFits(cell.name, field.value, role, values, override, at).map(issue => ({
          ...issue,
          row: -1,
          column: index
        }))
      );
    } else {
      headerIssues.push({
        ...computeIssue(cell.name, at, 'error', 'data-header', headerProblem),
        row: -1,
        column: index
      });
    }
    const type = role === 'plain' ? (override ?? inferred) : 'text';
    const valueType = type === 'date' && values.some(value => value.includes('T')) ? 'datetime' : type;
    if (checkHasMixedTemporalKinds(valueType, values)) {
      headerIssues.push({
        ...computeIssue(
          cell.name,
          at,
          'error',
          'data-temporal-kind',
          `Column \`${field.value}\` mixes calendar days and timestamps. Put them in separate columns so a day keeps its date type.`
        ),
        row: -1,
        column: index
      });
    }
    return {
      name: field.value,
      index,
      // A key or a fixed set is its values' union, so its values stay text whatever they look like.
      type,
      valueType,
      inferred: role === 'plain' ? inferred : 'text',
      role,
      hasBlank: values.some(value => value === ''),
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

/** The records as CSV, quoting a value only when it needs quotes, with no final line break. */
export function writeCsv(records: readonly (readonly string[])[], delimiter = ','): string {
  return records
    .map((record, index) => {
      if (record.length === 1 && record[0] === '') {
        return `${QUOTE}${QUOTE}`;
      }
      const fields = record.map(value => writeCsvField(value, delimiter));
      const first = fields[0];
      if (index === 0 && first?.startsWith('\uFEFF')) {
        fields[0] = `${QUOTE}${first}${QUOTE}`;
      }
      return fields.join(delimiter);
    })
    .join('\n');
}

/** File import refuses mismatched rows rather than inventing or discarding authored fields. */
export function readTableFile(
  text: string,
  fileName: string
): {readonly records: readonly (readonly string[])[]} | {readonly problem: string} {
  const normalized = text.replace(/^\uFEFF/, '');
  const delimiter = /\.tsv$/i.test(fileName) ? '\t' : ',';
  const parsed = parseCsv(normalized, delimiter);
  if (parsed.problem !== undefined) {
    return {problem: `${fileName} can’t be read: ${parsed.problem.message}`};
  }
  const [header = [], ...rows] = parsed.records;
  if (header.length === 0) {
    return {problem: `${fileName} holds no table.`};
  }
  const seen = new Set<string>();
  for (const field of header) {
    const repeated = checkRepeatedHeader(field.value, seen);
    if (repeated !== undefined) {
      return {problem: `${fileName} can’t be read: ${repeated}`};
    }
    seen.add(field.value);
  }
  const shapeProblem = checkRows(fileName, header, rows)[0];
  if (shapeProblem !== undefined) {
    return {problem: `${fileName} can’t be read: ${shapeProblem.message}`};
  }
  return {records: parsed.records.map(record => record.map(field => field.value))};
}

/** Reads spreadsheet records without normalizing their quoted payloads. */
export function parsePastedText(text: string): readonly (readonly string[])[] {
  const delimiter = readClipboardDelimiter(text);
  const parsed = parseCsv(text, delimiter);
  if (parsed.problem !== undefined) {
    // An unmatched quote is a stray character to a spreadsheet, so the text is read without quoting.
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
      .split('\n')
      .map(line => line.split(delimiter));
  }
  return parsed.records.map(record => record.map(field => field.value));
}

/** Rows as a spreadsheet pastes them: tab-separated, quoting only a field that needs it. */
export function writeTsv(records: readonly (readonly string[])[]): string {
  return writeCsv(records, '\t');
}
export function readCheckbox(value: string): boolean | undefined {
  return CHECKBOX_WORDS.get(value.toLowerCase());
}

/** A checkbox value as the CSV keeps it, `true` or `false`. Any other value is kept as it is. */
export function normalizeCheckbox(value: string): string {
  const isChecked = readCheckbox(value);
  return isChecked === undefined ? value : String(isChecked);
}
export function summarizeSelection(
  values: readonly {readonly value: string; readonly type: DataColumnType | undefined}[]
): {readonly text: string} {
  const numbers = values
    .filter(({value}) => readValueKind(value) === 'number')
    .map(({value}) => Number(value));
  const sum = numbers.reduce((total, value) => total + value, 0);
  const blanks = values.filter(({value}) => value === '').length;
  const misfits = values.filter(
    ({value, type}) => type !== undefined && type !== 'text' && !checkFitsType(value, type)
  );
  const parts = [
    formatCount(values.length, 'value', 'values'),
    ...(numbers.length > 0 ? [`sum ${sum.toLocaleString('en-US', {maximumFractionDigits: 10})}`] : []),
    ...(blanks > 0 ? [formatCount(blanks, 'blank', 'blanks')] : []),
    ...(misfits.length > 0 ? [describeMisfits(misfits.map(({type}) => type))] : [])
  ];
  return {text: parts.join(' · ')};
}

export function readDate(value: string): Date | undefined {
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
  if (!isRealDay || Number.isNaN(moment.getTime())) {
    return undefined;
  }
  return parts[0].length === DATE_ONLY_LENGTH ? markCalendarDate(moment) : moment;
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

function readColumnRole(name: string, cell: Pick<DataCell, 'key' | 'set'>): ColumnRole {
  if (cell.key === name) {
    return 'key';
  }
  return cell.set.includes(name) ? 'set' : 'plain';
}

function checkRepeatedHeader(name: string, seen: ReadonlySet<string>): string | undefined {
  return seen.has(name) ? `Another column is named \`${name}\`.` : undefined;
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
  const message = `Column \`${name}\` is a ${kind} column, so it stays text and can’t be typed \`${override}\`. Leave it out of \`types=\`, or out of \`${role}=\`.`;
  return [...setIssue, computeIssue(cellName, at, 'error', 'data-header', message)];
}

function checkAttributes(
  cell: Pick<DataCell, 'name' | 'key' | 'set' | 'types'>,
  header: CsvRecord
): readonly DataIssue[] {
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
        `\`${attribute}=\` names \`${column}\`, which isn’t a column. Name a column from the header.`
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
    return [{...computeIssue(cellName, span, 'error', 'data-shape', message), row: rowIndex}];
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
          misfitAt: computeFieldKey(rowIndex, column.index),
          row: rowIndex,
          column: column.index
        }
      ];
    }
    if (checkFitsType(field.value, column.type)) {
      return [];
    }
    if (column.type === 'text') {
      // Every value fits text, so only one that looks like a number gets here.
      const message = `\`${field.value}\` looks like a number, in text column \`${column.name}\`. It stays text.`;
      return [
        {
          ...computeIssue(cellName, at, 'warning', 'data-number-as-text', message),
          row: rowIndex,
          column: column.index
        }
      ];
    }
    const message = `\`${field.value}\` isn’t ${MISFIT_PHRASES[column.type]}, and column \`${column.name}\` holds ${KIND_PLURALS[column.type]}.`;
    return [
      {
        ...computeIssue(cellName, at, 'error', 'data-misfit', message),
        misfitAt: computeFieldKey(rowIndex, column.index),
        row: rowIndex,
        column: column.index,
        fixType: 'text'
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
  span: DataIssue['span'],
  severity: DataIssue['severity'],
  code: DataIssueCode,
  message: string
): DataIssue {
  return {
    cell,
    span: span === undefined ? undefined : {from: span.from, to: span.to},
    severity,
    code,
    message,
    misfitAt: undefined,
    row: undefined,
    column: undefined,
    fixType: undefined
  };
}

function computeFieldKey(rowIndex: number, columnIndex: number): string {
  return `${rowIndex}:${columnIndex}`;
}

/** `1 isn’t a number`, or `2 don’t fit their column` when the columns want different kinds. */
function describeMisfits(types: readonly (DataColumnType | undefined)[]): string {
  const [first] = types;
  const isOneType = first !== undefined && types.every(type => type === first);
  if (!isOneType) {
    return `${types.length} don’t fit their column`;
  }
  return types.length === 1
    ? `1 isn’t ${MISFIT_PHRASES[first]}`
    : `${types.length} aren’t ${KIND_PLURALS[first]}`;
}

function formatCount(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

/** A quoted tab belongs to a value, while a structural tab selects spreadsheet syntax. */
function readClipboardDelimiter(text: string): ',' | '\t' {
  let isQuoted = false;
  let isAtFieldStart = true;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === QUOTE && isAtFieldStart) {
      isQuoted = !isQuoted;
      continue;
    }
    if (isQuoted) {
      continue;
    }
    if (character === '\t') {
      return '\t';
    }
    isAtFieldStart = checkIsClipboardFieldBoundary(character);
  }
  return isQuoted && text.includes('\t') ? '\t' : ',';
}

function checkIsClipboardFieldBoundary(character: string | undefined): boolean {
  return character === ',' || character === '\n' || character === '\r';
}

function checkHasMixedTemporalKinds(columnType: DataColumn['valueType'], values: readonly string[]): boolean {
  return columnType === 'datetime' && values.some(value => DATE_PATTERN.test(value));
}
