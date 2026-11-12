import type {DataCell, DataColumnType} from '@typerionlabs/format';
import {readCheckbox, readDataTable, readDate} from '@typerionlabs/format/data';
import type {CsvRecord, DataColumn, DataTable} from '@typerionlabs/format/data';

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

/*
 * Constants.
 */

/** At 2,000 rows in one literal TypeScript gives up with "a union type that is too complex to represent". */
const ROWS_PER_PART = 500;

const ROW_TYPE = 'Row';

const ROWS_EXPORT = 'rows';

const KEY_LOOKUP = 'byKey';

const LOOKUP_PREFIX = 'by';

/** A header that is already a name, and a type name derived from one, which `_1` is not. */
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * TypeScript's library types the module reads, as a date column's `Date` and the lookup's
 * `Readonly<Record<…>>`. A key or set column named `date` would otherwise declare its own `Date` and break
 * the cell.
 */
const LIBRARY_TYPE_NAMES = ['Date', 'Readonly', 'Record'] as const;

/** Names the module declares or reads, which a derived name never shadows. */
const FIXED_NAMES: ReadonlySet<string> = new Set([ROW_TYPE, ROWS_EXPORT, KEY_LOOKUP, ...LIBRARY_TYPE_NAMES]);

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
      .filter(column => column.role !== 'plain')
      .map(column => [column, listDistinctValues(table, column)] as const)
  );
  const derived = claimDerivedNames(
    key,
    included.filter(column => column.role === 'set')
  );
  const fields = included.map(column => {
    // A blank key is the author's error, so a key's type stays its union. A blank checkbox is unchecked.
    const isOptional = column.hasBlank && column.role !== 'key' && column.type !== 'boolean';
    const blank = isOptional ? ' | undefined' : '';
    const keyType = column.role === 'key' ? derived.types.get(column) : undefined;
    const fieldType = keyType ?? computeFieldType(column, valuesByColumn.get(column));
    return `readonly ${JSON.stringify(column.name)}: ${fieldType}${blank}`;
  });
  const keyed = key === undefined ? '' : writeKeyExports(key, derived);
  const typescript = [
    "import {table} from 'typerion:view';\n",
    writeDerivedTypes(derived, valuesByColumn),
    `export type ${ROW_TYPE} = {${fields.join('; ')}};\n`,
    writeRowsExport(table, included, misfits),
    `Object.defineProperty(${ROWS_EXPORT}, 'columnTypes', {value: ${JSON.stringify(columnTypes)}});\n`,
    keyed,
    `table(${ROWS_EXPORT});\n`
  ].join('');
  const problems = table.issues.map(({cell, span, severity, code, message}) => ({
    cell,
    span,
    severity,
    code,
    message
  }));
  return {typescript, problems};
}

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
  return FIXED_NAMES.has(lookup) ? undefined : lookup;
}

/** The name a column gives its values, as `StarName` for `star_name`, if its header is a name. */
function computeColumnTypeName(column: string): string | undefined {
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

function writeDerivedTypes(
  derived: DerivedNames,
  valuesByColumn: ReadonlyMap<DataColumn, readonly string[]>
): string {
  return [...derived.types]
    .map(
      ([column, typeName]) =>
        `/** A value of the column \`${column.name}\`. */\nexport type ${typeName} = ${computeFieldType(column, valuesByColumn.get(column))};\n`
    )
    .join('');
}

/** The key's own type, where it has one, keeps the record's keys a union Python can read as a typed dict. */
function writeKeyExports(key: DataColumn, derived: DerivedNames): string {
  const propertyName = JSON.stringify(key.name);
  const keyType = derived.types.get(key) ?? `${ROW_TYPE}[${propertyName}]`;
  const byKey = `/** Each key selects its original row object. */\nexport const ${KEY_LOOKUP} = Object.fromEntries(${ROWS_EXPORT}.map((row): readonly [${keyType}, ${ROW_TYPE}] => [row[${propertyName}], row])) as Readonly<Record<${keyType}, ${ROW_TYPE}>>;\n`;
  if (derived.keyLookup === undefined) {
    return byKey;
  }
  return `${byKey}/** Each row by its \`${key.name}\`, the same lookup as \`${KEY_LOOKUP}\`. */\nexport const ${derived.keyLookup} = ${KEY_LOOKUP};\n`;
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

function listDistinctValues(table: DataTable, column: DataColumn): readonly string[] {
  return [...new Set(table.rows.map(row => row[column.index]?.value ?? ''))].filter(value => value !== '');
}

/** A key or set is spelled out as its values, so a hover shows them. */
function computeFieldType(column: DataColumn, values: readonly string[] | undefined): string {
  if (values === undefined) {
    return TS_TYPE_BY_DATA_TYPE[column.type];
  }
  return values.length === 0 ? 'never' : values.map(value => JSON.stringify(value)).join(' | ');
}

function writeValue(value: string, type: DataColumnType): string {
  if (type === 'boolean') {
    return String(readCheckbox(value) ?? false);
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

function computeFieldKey(rowIndex: number, columnIndex: number): string {
  return `${rowIndex}:${columnIndex}`;
}
