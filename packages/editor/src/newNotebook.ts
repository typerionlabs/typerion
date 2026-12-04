import type {Cell, CellLanguage, Notebook} from '@typerionlabs/format';
import {CELL_LANGUAGES} from '@typerionlabs/format/languages';
import * as v from 'valibot';

import {readLocal, writeLocal} from '#/lib/localStorage.ts';

/*
 * Constants.
 */

const LANGUAGE_KEY = 'typerion:last-cell-language';
const FIRST_CELL_NAME = 'cell-1';

/*
 * Schemas.
 */

const languageSchema = v.picklist(CELL_LANGUAGES);

/*
 * Helpers.
 */

/** @sideEffect Reads this browser's last cell-language choice. */
export function readLastCellLanguage(): CellLanguage {
  const parsed = v.safeParse(languageSchema, readLocal(LANGUAGE_KEY));
  return parsed.success ? parsed.output : 'ts';
}

/** @sideEffect Keeps this browser's choice. Refused storage uses TypeScript on the next visit. */
export function rememberCellLanguage(language: CellLanguage): void {
  writeLocal(LANGUAGE_KEY, language);
}

export function computeNewNotebook(language: CellLanguage = 'ts'): Notebook {
  return {
    title: '',
    summary: '',
    preview: undefined,
    frontMatter: {},
    cells: [computeNewCell(language, FIRST_CELL_NAME, '')],
    references: '',
    lock: {packages: {}, resolved: {}, kept: {}}
  };
}

/** A new cell with no attributes, as a fence with only its name reads. */
export function computeNewCell(language: CellLanguage, name: string, source: string): Cell {
  const fields = {
    name,
    source,
    read: undefined,
    classes: [],
    attributes: [],
    shell: undefined
  };
  switch (language) {
    case 'data':
      return {...fields, language, key: undefined, set: [], types: []};
    case 'sql':
      return {...fields, language, columns: undefined};
    case 'r':
      return {...fields, language, shares: undefined};
    case 'ts':
    case 'py':
    case 'lua':
    case 'md':
      return {...fields, language};
    default: {
      const unreachable: never = language;
      return unreachable;
    }
  }
}
