import {NotebookFileError} from '#/problems.ts';
import {CELL_NAME_PATTERN, READ_PARTS} from '#/schemas/notebook.ts';
import type {Attribute, CellLanguage, ReadPart} from '#/types/notebook.ts';

/*
 * Types.
 */

export type Braces = {
  readonly id: string | undefined;
  readonly classes: readonly string[];
  readonly attributes: readonly Attribute[];
};

export type FenceInfo = {readonly tag: string; readonly braces: Braces};

/*
 * Constants.
 */

/** The attribute that ties a companion fence, such as a view's HTML, to its cell. */
export const COMPANION_ATTRIBUTE = 'for';

export const READ_ATTRIBUTE = 'read';

export const KEY_ATTRIBUTE = 'key';
export const SET_ATTRIBUTE = 'set';
export const TYPES_ATTRIBUTE = 'types';
export const COLUMNS_ATTRIBUTE = 'columns';
export const SHARES_ATTRIBUTE = 'shares';

export const READ_ATTRIBUTES_BY_LANGUAGE: Readonly<Record<CellLanguage, ReadonlySet<string>>> = {
  md: new Set([READ_ATTRIBUTE]),
  ts: new Set([READ_ATTRIBUTE]),
  py: new Set([READ_ATTRIBUTE]),
  lua: new Set([READ_ATTRIBUTE]),
  data: new Set([READ_ATTRIBUTE, KEY_ATTRIBUTE, SET_ATTRIBUTE, TYPES_ATTRIBUTE]),
  sql: new Set([READ_ATTRIBUTE, COLUMNS_ATTRIBUTE]),
  r: new Set([READ_ATTRIBUTE, SHARES_ATTRIBUTE])
};

// A key starts only where a word does, so a long word is scanned once, not from each character.
const ATTRIBUTE_PATTERN = /#([\w-]+)|\.([\w-]+)|(?<![\w-])([\w-]+)=(?:"((?:[^"\\]|\\.)*)"|([^\s"}]+))/g;

// The spaces sit inside the optional group, so a long run of them is tried once.
const FENCE_INFO_PATTERN = /^([^\s{]*)(?:\s*\{(.*)\})?$/;

const NO_BRACES: Braces = {id: undefined, classes: [], attributes: []};

/*
 * Helpers.
 */

export function readFenceInfo(info: string): FenceInfo {
  const match = FENCE_INFO_PATTERN.exec(info.trim());
  if (match === null) {
    return {tag: '', braces: NO_BRACES};
  }
  return {tag: match[1] ?? '', braces: readBraces(match[2] ?? '')};
}

export function readBraces(text: string): Braces {
  const matches = [...text.matchAll(ATTRIBUTE_PATTERN)];
  return {
    id: matches.find(match => match[1] !== undefined)?.[1],
    classes: matches.flatMap(match => (match[2] === undefined ? [] : [match[2]])),
    attributes: matches.flatMap(match => (match[3] === undefined ? [] : [readAttribute(match)]))
  };
}

export function keepUnread(attributes: readonly Attribute[], language: CellLanguage): readonly Attribute[] {
  const read = READ_ATTRIBUTES_BY_LANGUAGE[language];
  return attributes.filter(([key]) => !read.has(key));
}

/** The first of a repeated attribute counts. */
export function findAttribute(attributes: readonly Attribute[], key: string): string | undefined {
  return attributes.find(([name]) => name === key)?.[1];
}

export function readReadParts(
  attributes: readonly Attribute[],
  line: number
): readonly ReadPart[] | undefined {
  const value = findAttribute(attributes, READ_ATTRIBUTE);
  if (value === undefined) {
    return undefined;
  }
  const parts = value === '' ? [] : value.split(' ');
  const unknown = parts.find(part => !(READ_PARTS as readonly string[]).includes(part));
  if (unknown !== undefined) {
    throw new NotebookFileError(
      'invalid-read-part',
      line,
      `"${unknown}" is not something a reader sees: use code or output.`
    );
  }
  return parts as readonly ReadPart[];
}

/** @sideEffect Adds `name` to `names`. */
export function claimCellName(names: Set<string>, name: string, line: number): void {
  if (!CELL_NAME_PATTERN.test(name)) {
    throw new NotebookFileError(
      'invalid-cell-name',
      line,
      `"${name}" is not a cell name: use lowercase letters, digits and dashes.`
    );
  }
  if (names.has(name)) {
    throw new NotebookFileError('duplicate-cell-name', line, `Two cells are named "${name}".`);
  }
  names.add(name);
}

function readAttribute(match: RegExpExecArray): Attribute {
  const quoted = match[4];
  if (quoted !== undefined) {
    return [match[3] ?? '', quoted.replace(/\\(.)/g, '$1')];
  }
  return [match[3] ?? '', match[5] ?? ''];
}
