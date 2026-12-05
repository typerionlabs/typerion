import type {CellIdentity, CellKind, LanguageOfKind} from '#/types/notebook.ts';

/*
 * Types.
 */

type LanguageNames = {
  readonly name: string;
  readonly short: string;
  readonly full: string;
  readonly sourceName: string;
};

export type CellLanguage = keyof typeof LANGUAGES;

export type RuntimeLanguage = (typeof LANGUAGES)[CellLanguage]['runtimeName'];

export type WorkerLanguage = {
  readonly [Language in CellLanguage]: (typeof LANGUAGES)[Language]['kind'] extends 'worker'
    ? (typeof LANGUAGES)[Language]['runtimeName']
    : never;
}[CellLanguage];

/*
 * Constants.
 */

/** Stored identities and wire identities stay distinct. */
export const LANGUAGES = {
  md: {kind: 'text', runtimeName: 'typescript'},
  data: {kind: 'data', runtimeName: 'typescript'},
  ts: {kind: 'compiled', runtimeName: 'typescript'},
  py: {kind: 'worker', runtimeName: 'python'},
  r: {kind: 'worker', runtimeName: 'r'},
  lua: {kind: 'worker', runtimeName: 'lua'},
  sql: {kind: 'query', runtimeName: 'sql'}
} as const;

/** Labels stay independent of file fences and package-lock metadata. */
export const LANGUAGE_NAMES = {
  md: {name: 'Text', short: 'MD', full: 'Text, written in Markdown', sourceName: 'Markdown'},
  data: {name: 'Data', short: 'DATA', full: 'Data you type in', sourceName: 'CSV'},
  ts: {name: 'TypeScript', short: 'TS', full: 'TypeScript', sourceName: 'TypeScript'},
  py: {name: 'Python', short: 'PY', full: 'Python', sourceName: 'Python'},
  r: {name: 'R', short: 'R', full: 'R', sourceName: 'R'},
  lua: {name: 'Lua', short: 'LUA', full: 'Lua 5.4', sourceName: 'Lua'},
  sql: {name: 'SQL', short: 'SQL', full: 'SQL, run by DuckDB', sourceName: 'SQL'}
} as const satisfies Readonly<Record<CellLanguage, LanguageNames>>;

export const CELL_LANGUAGES = /* @__PURE__ */ Object.keys(LANGUAGES) as CellLanguage[];

/*
 * Helpers.
 */

/** Code fences include authored data. Text uses a cell marker instead. */
export function isCodeCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<Exclude<CellKind, 'text'>>} {
  const kind = readLanguageKind(cell?.language);
  return kind !== undefined && kind !== 'text';
}

export function isTextCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'text'>} {
  return readLanguageKind(cell?.language) === 'text';
}

export function isDataCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'data'>} {
  return readLanguageKind(cell?.language) === 'data';
}

export function isQueryCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'query'>} {
  return readLanguageKind(cell?.language) === 'query';
}

export function isWorkerCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'worker'>} {
  return readLanguageKind(cell?.language) === 'worker';
}

export function isCompiledCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'compiled'>} {
  return readLanguageKind(cell?.language) === 'compiled';
}

/** Classifies stored identities without loading file-fence or package-lock metadata. */
export function readLanguageKind(language: string | undefined): CellKind | undefined {
  if (language === undefined || !Object.hasOwn(LANGUAGES, language)) {
    return undefined;
  }
  return LANGUAGES[language as CellLanguage].kind;
}
