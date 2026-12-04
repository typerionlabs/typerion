import type {Cell, Notebook, ResultColumn} from '@typerionlabs/format';
import {computeSqlTableName, listPythonExports, listRExports} from '@typerionlabs/format/cells';
import {readDataTable} from '@typerionlabs/format/data';

import type {ValueExports} from '#/types/compile.ts';
import type {PythonSharedTypes} from '#/types/python.ts';

/*
 * Types.
 */

export type SqlCompletionName = {
  readonly name: string;
  readonly cellName: string;
  readonly exportName: string;
  readonly kind: 'data' | 'sql' | 'ts' | 'py' | 'r';
};

export type SqlCompletionTable = SqlCompletionName & {readonly columns: readonly ResultColumn[]};

export type SqlCompletionValue = SqlCompletionName & {readonly type: string};

export type SqlCompletionCatalog = {
  readonly tables: readonly SqlCompletionTable[];
  readonly values: readonly SqlCompletionValue[];
  readonly names: readonly SqlCompletionName[];
};

/*
 * Constants.
 */

const SQL_PARAMETER_TYPES: readonly string[] = ['number', 'bigint', 'boolean', 'string', 'null', 'Date'];

/** Reads only cells above the named cell. Unclassified exports remain names, not tables or values. */
export function readSqlCompletionCatalog(
  notebook: Notebook,
  cellName: string,
  exportsByCell?: ReadonlyMap<string, ValueExports>,
  pythonTypes?: PythonSharedTypes
): SqlCompletionCatalog {
  const index = notebook.cells.findIndex(cell => cell.name === cellName);
  const above = index < 0 ? [] : notebook.cells.slice(0, index);
  const entries = above.flatMap(cell => readNames(cell, exportsByCell));
  const values = entries.flatMap(entry => readScalar(entry, pythonTypes) ?? []);
  const valueNames = new Set(values.map(value => value.name));
  return {
    tables: above.flatMap(readTable),
    values,
    names: entries.filter(entry => !valueNames.has(entry.name))
  };
}

/*
 * Helpers.
 */

function readTable(cell: Cell): readonly SqlCompletionTable[] {
  if (cell.language === 'sql') {
    return [
      {
        name: `cell.${computeSqlTableName(cell.name)}`,
        cellName: cell.name,
        exportName: 'rows',
        kind: 'sql',
        columns: cell.columns ?? []
      }
    ];
  }
  if (cell.language === 'data') {
    const columns = readDataTable(cell)
      .columns.filter(column => column.isValid)
      .map(({name, valueType, hasBlank}) => ({name, type: valueType, hasBlank}));
    return [
      {
        name: `cell.${computeSqlTableName(cell.name)}`,
        cellName: cell.name,
        exportName: 'rows',
        kind: 'data',
        columns
      }
    ];
  }
  return [];
}

function readNames(
  cell: Cell,
  exportsByCell: ReadonlyMap<string, ValueExports> | undefined
): readonly SqlCompletionName[] {
  if (cell.language !== 'ts' && cell.language !== 'py' && cell.language !== 'r') {
    return [];
  }
  const kind = cell.language;
  return readExportNames(cell, exportsByCell).map(exportName => ({
    name: `cell.${computeSqlTableName(cell.name)}.${exportName}`,
    cellName: cell.name,
    exportName,
    kind
  }));
}

function readExportNames(
  cell: Extract<Cell, {readonly language: 'ts' | 'py'}> | Extract<Cell, {readonly language: 'r'}>,
  exportsByCell: ReadonlyMap<string, ValueExports> | undefined
): readonly string[] {
  if (cell.language === 'py') {
    return listPythonExports(cell.source);
  }
  if (cell.language === 'r') {
    return listRExports(cell.source);
  }
  return exportsByCell?.get(cell.name)?.names ?? [];
}

function readScalar(
  entry: SqlCompletionName,
  pythonTypes: PythonSharedTypes | undefined
): SqlCompletionValue | undefined {
  if (entry.kind !== 'py') {
    return undefined;
  }
  const type = pythonTypes?.get(entry.cellName)?.get(entry.exportName);
  if (type === undefined || !type.split('|').every(part => SQL_PARAMETER_TYPES.includes(part.trim()))) {
    return undefined;
  }
  return {...entry, type};
}
