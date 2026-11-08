import type {DataCell, DataColumnType} from '@typerionlabs/format';
import {readCheckbox, readDataTable, readDate} from '@typerionlabs/format/data';
import type {CsvRecord, DataColumn, DataTable} from '@typerionlabs/format/data';

import type {SourceProblem} from '#/types/compile.ts';

/** At 2,000 rows in one literal TypeScript gives up with "a union type that is too complex to represent". */
const ROWS_PER_PART = 500;

const ROW_TYPE = 'Row';

const ROWS_EXPORT = 'rows';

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
  const fields = included.map(column => {
    // A blank key is the author's error, so a key's type stays its union. A blank checkbox is unchecked.
    const isOptional = column.hasBlank && column.role !== 'key' && column.type !== 'boolean';
    const blank = isOptional ? ' | undefined' : '';
    return `readonly ${JSON.stringify(column.name)}: ${computeFieldType(column, valuesByColumn.get(column))}${blank}`;
  });
  const keyed = key === undefined ? '' : writeKeyExport(key);
  const typescript = [
    "import {table} from 'typerion:view';\n",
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

function writeKeyExport(key: DataColumn): string {
  const propertyName = JSON.stringify(key.name);
  const keyType = `${ROW_TYPE}[${propertyName}]`;
  return `/** Each key selects its original row object. */\nexport const byKey = Object.fromEntries(${ROWS_EXPORT}.map((row): readonly [${keyType}, ${ROW_TYPE}] => [row[${propertyName}], row])) as Readonly<Record<${keyType}, ${ROW_TYPE}>>;\n`;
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
