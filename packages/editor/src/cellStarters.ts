/*
 * A new cell's first lines, which never open in an error. A code cell starts by importing what the
 * nearest cell above it shares, and a query by reading the nearest table above it, each from a cell
 * with no error of its own. With none, it starts blank, which runs and shows nothing. An R cell reads
 * another's names in place, as `cell.<name>::x`, so it starts blank too.
 */

import type {CellLanguage} from '@typerionlabs/format';
import {computeSqlTableName, LANGUAGE_SYNTAX, SQL_CELL_CATALOG} from '@typerionlabs/format/cells';

import {EDITING_LANGUAGES} from '#/editingLanguages.ts';

/*
 * Types.
 */

/** A cell above a new one, as its starter reads it. */
export type StarterCell = {
  readonly name: string;
  readonly language: CellLanguage;
  readonly source: string;
  /** Whether the cell's check or last run failed. */
  readonly isInError: boolean;
};

/*
 * Constants.
 */

/** A data cell's first table: a column of names and one of numbers. */
const DATA_STARTER = 'name,value\nfirst,1';

/*
 * Helpers.
 */

/** A new cell's first lines in `language`, from the cells above it, nearest last. */
export function computeCellStarter(language: CellLanguage, cellsAbove: readonly StarterCell[]): string {
  const {starter} = EDITING_LANGUAGES[language];
  switch (starter) {
    case 'data':
      return DATA_STARTER;
    case 'query':
      return computeQueryStarter(cellsAbove);
    case undefined:
      return '';
    case 'imports':
      break;
    default:
      throw new Error(`Unknown starter: ${String(starter satisfies never)}`);
  }
  const syntax = LANGUAGE_SYNTAX[language];
  if (syntax.writeStarterImport === undefined) {
    return '';
  }
  const source = cellsAbove
    .toReversed()
    .filter(cell => !cell.isInError)
    .map(cell => ({
      name: cell.name,
      exports: LANGUAGE_SYNTAX[cell.language].listStarterShares?.(cell.source) ?? []
    }))
    .find(cell => cell.exports.some(shared => syntax.canImportTypes || shared.kind === 'value'));
  if (source === undefined) {
    return '';
  }
  return syntax.writeStarterImport(source.name, source.exports);
}

/** A query that reads the nearest table above, a data cell's or another query's, whole. */
function computeQueryStarter(cellsAbove: readonly StarterCell[]): string {
  const table = cellsAbove.toReversed().find(cell => {
    const {starter} = EDITING_LANGUAGES[cell.language];
    return !cell.isInError && (starter === 'data' || starter === 'query');
  });
  if (table === undefined) {
    return '';
  }
  return `select *\nfrom ${SQL_CELL_CATALOG}.${computeSqlTableName(table.name)}`;
}
