import {
  COLUMNS_ATTRIBUTE,
  findAttribute,
  keepUnread,
  KEY_ATTRIBUTE,
  readReadParts,
  SET_ATTRIBUTE,
  SHARES_ATTRIBUTE,
  TYPES_ATTRIBUTE
} from '#/attributes.ts';
import type {Braces} from '#/attributes.ts';
import {findCsvProblem} from '#/csv.ts';
import {mapDataSourcePoint} from '#/dataFileSource.ts';
import type {DataSourceMapping} from '#/dataFileSource.ts';
import {FILE_LANGUAGES} from '#/fileLanguages.ts';
import {CELL_LANGUAGES, LANGUAGES} from '#/languages.ts';
import {decodeMetadataName, decodePercentPart} from '#/metadataNames.ts';
import {NotebookFileError} from '#/problems.ts';
import {DATA_COLUMN_TYPES, RESULT_COLUMN_TYPES} from '#/schemas/notebook.ts';
import type {
  Cell,
  CellLanguage,
  DataCell,
  DataColumnType,
  ResultColumn,
  ResultColumnType,
  SharedName
} from '#/types/notebook.ts';

/*
 * Types.
 */

export type CodeLanguage = Exclude<CellLanguage, 'md'>;

export type CellFence = {
  readonly name: string;
  readonly braces: Braces;
  readonly source: string;
  readonly line: number;
};

/*
 * Constants.
 */

const LANGUAGE_BY_TAG: Readonly<Record<string, CodeLanguage>> = Object.fromEntries(
  CELL_LANGUAGES.flatMap(language =>
    FILE_LANGUAGES[language].fenceTags.map(tag => [tag, language as CodeLanguage])
  )
);

/** After a result column's type, for a column that held a null. */
const BLANK_MARK = '?';

/*
 * Helpers.
 */

export function checkIsCellTag(tag: string): boolean {
  return Object.hasOwn(LANGUAGE_BY_TAG, tag);
}

export function readCellLanguage(tag: string, line: number): CodeLanguage {
  const language = Object.hasOwn(LANGUAGE_BY_TAG, tag) ? LANGUAGE_BY_TAG[tag] : undefined;
  if (language === undefined) {
    throw new NotebookFileError(
      'unknown-cell-language',
      line,
      `"${tag}" is not a cell language: use ts, python, r, lua, csv or sql.`
    );
  }
  return language;
}

export function readCodeCell(
  fence: CellFence,
  language: CodeLanguage,
  mapping: DataSourceMapping | undefined
): Cell {
  const {attributes, classes} = fence.braces;
  if (LANGUAGES[language].kind === 'data') {
    checkCsv(fence.source, fence.line + 1, mapping);
  }
  const fields = {
    name: fence.name,
    source: fence.source,
    read: readReadParts(attributes, fence.line),
    classes,
    attributes: keepUnread(attributes, language),
    shell: undefined
  };
  switch (language) {
    case 'data': {
      const key = findAttribute(attributes, KEY_ATTRIBUTE);
      return {
        ...fields,
        language,
        key: key === undefined ? undefined : readColumnName(key, fence.line),
        set: readSet(findAttribute(attributes, SET_ATTRIBUTE), fence.line),
        types: readColumnTypes(findAttribute(attributes, TYPES_ATTRIBUTE), fence.line)
      };
    }
    case 'sql':
      return {
        ...fields,
        language,
        columns: readResultColumns(findAttribute(attributes, COLUMNS_ATTRIBUTE), fence.line)
      };
    case 'r':
      return {
        ...fields,
        language,
        shares: readSharedNames(findAttribute(attributes, SHARES_ATTRIBUTE), fence.line)
      };
    case 'ts':
    case 'py':
    case 'lua':
      return {...fields, language};
    default: {
      const unreachable: never = language;
      return unreachable;
    }
  }
}

/** Encoded header line breaks must not shift file diagnostics. */
function checkCsv(source: string, firstLine: number, mapping: DataSourceMapping | undefined): void {
  const problem = findCsvProblem(source);
  if (problem === undefined) {
    return;
  }
  let line = 1;
  let column = 1;
  for (let index = 0; index < problem.offset; index += 1) {
    if (source[index] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  const filePoint = mapDataSourcePoint(mapping, {line, column}, 'start');
  throw new NotebookFileError(problem.code, firstLine + filePoint.line - 1, problem.message);
}

function readColumnName(text: string, line: number): string {
  const name = decodeMetadataName(text);
  if (name === undefined) {
    throw new NotebookFileError(
      'invalid-column-name',
      line,
      `"${text}" is not a column name: percent-encode the name, or write % for an empty name.`
    );
  }
  return name;
}

function readSet(text: string | undefined, line: number): readonly string[] {
  return text === undefined || text === '' ? [] : text.split(' ').map(name => readColumnName(name, line));
}

/** A repeated column keeps its first place and its last type. */
function readColumnTypes(text: string | undefined, line: number): DataCell['types'] {
  if (text === undefined || text === '') {
    return [];
  }
  const types = new Map<string, DataColumnType>();
  for (const entry of text.split(' ')) {
    const separator = entry.indexOf(':');
    const name = separator <= 0 ? undefined : decodeMetadataName(entry.slice(0, separator));
    const type = entry.slice(separator + 1);
    if (name === undefined || !(DATA_COLUMN_TYPES as readonly string[]).includes(type)) {
      throw new NotebookFileError(
        'invalid-column-type',
        line,
        `"${entry}" is not a column's type: write the column, a colon, and number, text, boolean or date.`
      );
    }
    types.set(name, type as DataColumnType);
  }
  return [...types].map(([name, type]) => ({name, type}));
}

/** `columns="year:number note:text?"`, split at each entry's last colon. */
function readResultColumns(text: string | undefined, line: number): readonly ResultColumn[] | undefined {
  if (text === undefined) {
    return undefined;
  }
  return (text === '' ? [] : text.split(' ')).map(entry => {
    const separator = entry.lastIndexOf(':');
    const hasBlank = entry.endsWith(BLANK_MARK);
    const type = entry.slice(separator + 1, hasBlank ? -BLANK_MARK.length : undefined);
    const name = separator <= 0 ? undefined : decodeMetadataName(entry.slice(0, separator));
    if (name === undefined || !(RESULT_COLUMN_TYPES as readonly string[]).includes(type)) {
      throw new NotebookFileError(
        'invalid-result-column',
        line,
        `"${entry}" is not a result column: write the column, a colon, and number, text, boolean, date or other, with ? after it for one that holds a null.`
      );
    }
    return {name, type: type as ResultColumnType, hasBlank};
  });
}

/** Split at each entry's first colon, since a type can hold colons. A repeated name keeps its last type. */
function readSharedNames(text: string | undefined, line: number): readonly SharedName[] | undefined {
  if (text === undefined) {
    return undefined;
  }
  const shares = new Map<string, string>();
  for (const entry of text === '' ? [] : text.split(' ')) {
    addSharedName(shares, entry, line);
  }
  return [...shares].map(([name, type]) => ({name, type}));
}

/** @sideEffect Stores a validated shared declaration in `shares`. */
function addSharedName(shares: Map<string, string>, entry: string, line: number): void {
  const separator = entry.indexOf(':');
  const isSplit = separator > 0 && separator < entry.length - 1;
  const name = isSplit ? decodeMetadataName(entry.slice(0, separator)) : undefined;
  const type = isSplit ? decodePercentPart(entry.slice(separator + 1)) : undefined;
  if (name === undefined || name === '' || type === undefined) {
    throw new NotebookFileError(
      'invalid-shared-name',
      line,
      `"${entry}" is not a shared name: write the name, a colon, and its TypeScript type, or R for one only R cells read.`
    );
  }
  shares.set(name, type);
}
