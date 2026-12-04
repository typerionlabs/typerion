import type {DataCell, DataColumnType} from '@typerionlabs/format';
import {
  computeColumnTypeName,
  computeKeyLookupName,
  DATA_KEY_LOOKUP,
  readCheckbox,
  readDataTable,
  readDate
} from '@typerionlabs/format/data';
import type {CsvRecord, DataColumn, DataTable} from '@typerionlabs/format/data';
import {CALENDAR_DATE_TYPE} from '@typerionlabs/format/temporal';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

/** The names a cell's key and set columns give themselves, each unique in the module. */
type DerivedNames = {
  /** The key column's type first, then each set column's. */
  readonly types: ReadonlyMap<DataColumn, string>;
  readonly keyLookup: string | undefined;
};

/** Quoted names and generated aliases point to whole CSV fields, not proportional character ranges. */
export type DataCellOrigins = {
  readonly mapping: readonly {
    readonly from: number;
    readonly to: number;
    readonly field: CsvRecord[number];
  }[];
  readonly keyFields: ReadonlyMap<string, CsvRecord[number]> | undefined;
};

type DataWriter = {
  readonly chunks: string[];
  readonly mapping: DataCellOrigins['mapping'][number][];
  offset: number;
};

/*
 * Constants.
 */

/** At 2,000 rows in one literal TypeScript gives up with "a union type that is too complex to represent". */
const ROWS_PER_PART = 500;

const ROW_TYPE = 'Row';

const ROWS_EXPORT = 'rows';

/**
 * TypeScript's library types the module reads, as a date column's `Date` and the lookup's
 * `Readonly<Record<…>>`. A key or set column named `date` would otherwise declare its own `Date` and break
 * the cell.
 */
const LIBRARY_TYPE_NAMES = ['Date', 'Readonly', 'Record'] as const;

/** Names the module declares or reads, which a derived name never shadows. */
const FIXED_NAMES: ReadonlySet<string> = new Set([
  ROW_TYPE,
  ROWS_EXPORT,
  DATA_KEY_LOOKUP,
  ...LIBRARY_TYPE_NAMES
]);

/** Fits any type, so the module still checks. The value's own error stops the cell from running. */
const MISFIT_VALUE = 'undefined!';

const TS_TYPE_BY_DATA_TYPE: Readonly<Record<DataColumnType, string>> = {
  number: 'number',
  text: 'string',
  boolean: 'boolean',
  date: 'Date'
};

/** Every annotation is written out, so a hover reads `Row`, not the object type behind it. */
export function compileDataCell(cell: DataCell): {
  readonly typescript: string;
  readonly problems: readonly SourceProblem[];
  readonly origins: DataCellOrigins;
} {
  const table = readDataTable(cell);
  const misfits = new Set(
    table.issues.flatMap(issue => (issue.misfitAt === undefined ? [] : [issue.misfitAt]))
  );
  const included = table.columns.filter(column => column.isValid);
  const columnTypes = included.map(column => ({
    name: column.name,
    type: column.valueType,
    hasBlank: column.hasBlank
  }));
  const key = included.find(column => column.role === 'key');
  const valuesByColumn = new Map(
    included
      .filter(column => column.role !== 'plain')
      .map(column => [column, collectDistinctFields(table, column)] as const)
  );
  const derived = claimDerivedNames(
    key,
    included.filter(column => column.role === 'set')
  );
  const writer: DataWriter = {chunks: [], mapping: [], offset: 0};
  appendText(writer, "import {table} from 'typerion:view';\n");
  writeDerivedTypes(writer, table, derived, valuesByColumn);
  writeRowType(writer, table, included, derived, valuesByColumn);
  appendText(writer, writeRowsExport(table, included, misfits));
  appendText(
    writer,
    `Object.defineProperty(${ROWS_EXPORT}, 'columnTypes', {value: ${JSON.stringify(columnTypes)}});\n`
  );
  if (key !== undefined) {
    writeKeyExports(writer, table, key, derived);
  }
  appendText(writer, `table(${ROWS_EXPORT});\n`);
  const typescript = writer.chunks.join('');
  const problems = table.issues.map(({cell, span, severity, code, message}) => ({
    cell,
    span,
    severity,
    code,
    message
  }));
  return {
    typescript,
    problems,
    origins: {mapping: writer.mapping, keyFields: key === undefined ? undefined : valuesByColumn.get(key)}
  };
}

/*
 * Helpers.
 */

/** The key's names come first, then each set column's in order, so the first to claim a name keeps it. */
function claimDerivedNames(key: DataColumn | undefined, sets: readonly DataColumn[]): DerivedNames {
  const taken = new Set(FIXED_NAMES);
  const claim = (name: string | undefined): string | undefined => {
    if (name === undefined || taken.has(name)) {
      return undefined;
    }
    taken.add(name);
    return name;
  };
  const keyed = key === undefined ? [] : [key];
  const types = new Map(
    [...keyed, ...sets].flatMap(column => {
      const typeName = claim(computeColumnTypeName(column.name));
      return typeName === undefined ? [] : [[column, typeName] as const];
    })
  );
  const lookupName = key === undefined ? undefined : computeKeyLookupName(key.name);
  const keyLookup = claim(lookupName);
  return {types, keyLookup};
}

/** @sideEffect Appends mapped declarations to the generated module. */
function writeDerivedTypes(
  writer: DataWriter,
  table: DataTable,
  derived: DerivedNames,
  valuesByColumn: ReadonlyMap<DataColumn, ReadonlyMap<string, CsvRecord[number]>>
): void {
  for (const [column, typeName] of derived.types) {
    appendText(writer, `/** A value of the column \`${column.name}\`. */\nexport type `);
    appendField(writer, typeName, table.header[column.index]);
    appendText(writer, ' = ');
    writeFieldType(writer, column, valuesByColumn.get(column));
    appendText(writer, ';\n');
  }
}

/** @sideEffect Appends the row's mapped property declarations. */
function writeRowType(
  writer: DataWriter,
  table: DataTable,
  included: readonly DataColumn[],
  derived: DerivedNames,
  valuesByColumn: ReadonlyMap<DataColumn, ReadonlyMap<string, CsvRecord[number]>>
): void {
  appendText(writer, `export type ${ROW_TYPE} = {`);
  for (const [index, column] of included.entries()) {
    if (index > 0) {
      appendText(writer, '; ');
    }
    appendText(writer, 'readonly ');
    appendField(writer, JSON.stringify(column.name), table.header[column.index]);
    appendText(writer, ': ');
    const keyType = column.role === 'key' ? derived.types.get(column) : undefined;
    if (keyType === undefined) {
      writeFieldType(writer, column, valuesByColumn.get(column));
    } else {
      appendText(writer, keyType);
    }
    // Blank keys remain an authoring error, and blank checkboxes are unchecked.
    if (column.hasBlank && column.role !== 'key' && column.type !== 'boolean') {
      appendText(writer, ' | null');
    }
  }
  appendText(writer, '};\n');
}

/**
 * The key's own type keeps the record's keys a union Python can read as a typed dict.
 * @sideEffect Appends mapped lookup declarations.
 */
function writeKeyExports(writer: DataWriter, table: DataTable, key: DataColumn, derived: DerivedNames): void {
  const propertyName = JSON.stringify(key.name);
  const keyType = derived.types.get(key) ?? `${ROW_TYPE}[${propertyName}]`;
  appendText(writer, '/** Each key selects its original row object. */\nexport const ');
  appendField(writer, DATA_KEY_LOOKUP, table.header[key.index]);
  appendText(
    writer,
    ` = Object.fromEntries(${ROWS_EXPORT}.map((row): readonly [${keyType}, ${ROW_TYPE}] => [row[${propertyName}], row])) as Readonly<Record<${keyType}, ${ROW_TYPE}>>;\n`
  );
  if (derived.keyLookup === undefined) {
    return;
  }
  appendText(
    writer,
    `/** Each row by its \`${key.name}\`, the same lookup as \`${DATA_KEY_LOOKUP}\`. */\nexport const `
  );
  appendField(writer, derived.keyLookup, table.header[key.index]);
  appendText(writer, ` = ${DATA_KEY_LOOKUP};\n`);
}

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

function collectDistinctFields(table: DataTable, column: DataColumn): ReadonlyMap<string, CsvRecord[number]> {
  const fields = new Map<string, CsvRecord[number]>();
  for (const row of table.rows) {
    const field = row[column.index];
    if (field !== undefined && field.value !== '' && !fields.has(field.value)) {
      fields.set(field.value, field);
    }
  }
  return fields;
}

/** @sideEffect Appends a type whose literal members retain their authored fields. */
function writeFieldType(
  writer: DataWriter,
  column: DataColumn,
  values: ReadonlyMap<string, CsvRecord[number]> | undefined
): void {
  if (values === undefined) {
    appendText(writer, column.valueType === 'date' ? CALENDAR_DATE_TYPE : TS_TYPE_BY_DATA_TYPE[column.type]);
    return;
  }
  if (values.size === 0) {
    appendText(writer, 'never');
    return;
  }
  let separator = '';
  for (const [value, field] of values) {
    appendText(writer, separator);
    appendField(writer, JSON.stringify(value), field);
    separator = ' | ';
  }
}

/** @sideEffect Advances the generated module's cursor. */
function appendText(writer: DataWriter, text: string): void {
  writer.chunks.push(text);
  writer.offset += text.length;
}

/** @sideEffect Retains the whole authored field for this generated token. */
function appendField(writer: DataWriter, text: string, field: CsvRecord[number] | undefined): void {
  if (field === undefined) {
    throw new Error('A generated data declaration has no authored CSV field.');
  }
  const from = writer.offset;
  appendText(writer, text);
  writer.mapping.push({from, to: writer.offset, field});
}

function writeValue(value: string, type: DataColumnType): string {
  if (type === 'boolean') {
    return String(readCheckbox(value) ?? false);
  }
  if (value === '') {
    return 'null';
  }
  if (type === 'number') {
    return value;
  }
  if (type === 'date') {
    const date = readDate(value);
    const literal = `new Date(${JSON.stringify(date?.toISOString() ?? value)})`;
    return columnDateLiteral(value, literal);
  }
  return JSON.stringify(value);
}

function columnDateLiteral(value: string, literal: string): string {
  if (value.includes('T')) {
    return literal;
  }
  return `Object.defineProperty(${literal}, '__typerionCalendarDate', {value: true}) as ${CALENDAR_DATE_TYPE}`;
}
function computeFieldKey(rowIndex: number, columnIndex: number): string {
  return `${rowIndex}:${columnIndex}`;
}
