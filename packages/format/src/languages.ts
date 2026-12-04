import type {
  CellIdentity,
  CellKind,
  LanguageOfKind,
  LockEcosystem,
  RuntimeCellLanguages
} from '#/types/notebook.ts';

/*
 * Types.
 */

type LanguageDefinition = {
  readonly id: string;
  readonly name: string;
  readonly short: string;
  readonly full: string;
  readonly sourceName: string;
  readonly fenceTags: readonly string[];
  readonly fenceTag: string | undefined;
  readonly kind: 'text' | 'data' | 'compiled' | 'query' | 'worker';
  readonly runtimeName: string;
  readonly lockEcosystem: LockEcosystem | undefined;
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

/**
 * File identities and message identities stay separate so stored notebooks and recordings keep their names.
 */
export const LANGUAGES = {
  md: {
    id: 'md',
    name: 'Text',
    short: 'MD',
    full: 'Text, written in Markdown',
    sourceName: 'Markdown',
    fenceTags: [],
    fenceTag: undefined,
    kind: 'text',
    runtimeName: 'typescript',
    lockEcosystem: undefined
  },
  data: {
    id: 'data',
    name: 'Data',
    short: 'DATA',
    full: 'Data you type in',
    sourceName: 'CSV',
    fenceTags: ['csv'],
    fenceTag: 'csv',
    kind: 'data',
    runtimeName: 'typescript',
    lockEcosystem: undefined
  },
  ts: {
    id: 'ts',
    name: 'TypeScript',
    short: 'TS',
    full: 'TypeScript',
    sourceName: 'TypeScript',
    fenceTags: ['ts', 'typescript'],
    fenceTag: 'ts',
    kind: 'compiled',
    runtimeName: 'typescript',
    lockEcosystem: 'npm'
  },
  py: {
    id: 'py',
    name: 'Python',
    short: 'PY',
    full: 'Python',
    sourceName: 'Python',
    fenceTags: ['python', 'py'],
    fenceTag: 'python',
    kind: 'worker',
    runtimeName: 'python',
    lockEcosystem: 'pypi'
  },
  r: {
    id: 'r',
    name: 'R',
    short: 'R',
    full: 'R',
    sourceName: 'R',
    fenceTags: ['r'],
    fenceTag: 'r',
    kind: 'worker',
    runtimeName: 'r',
    lockEcosystem: 'cran'
  },
  lua: {
    id: 'lua',
    name: 'Lua',
    short: 'LUA',
    full: 'Lua 5.4',
    sourceName: 'Lua',
    fenceTags: ['lua'],
    fenceTag: 'lua',
    kind: 'worker',
    runtimeName: 'lua',
    lockEcosystem: 'luarocks'
  },
  sql: {
    id: 'sql',
    name: 'SQL',
    short: 'SQL',
    full: 'SQL, run by DuckDB',
    sourceName: 'SQL',
    fenceTags: ['sql'],
    fenceTag: 'sql',
    kind: 'query',
    runtimeName: 'sql',
    lockEcosystem: undefined
  }
} as const satisfies Readonly<Record<string, LanguageDefinition>>;

export const CELL_LANGUAGES = Object.keys(LANGUAGES) as CellLanguage[];

/** Text and data share the compiled wire identity, whose reverse lookup names its code language. */
export const CELL_LANGUAGE_BY_RUNTIME = Object.fromEntries(
  CELL_LANGUAGES.flatMap(language => {
    const definition = LANGUAGES[language];
    return definition.kind === 'text' || definition.kind === 'data'
      ? []
      : [[definition.runtimeName, language]];
  })
) as RuntimeCellLanguages;

/*
 * Helpers.
 */

/** Code fences include authored data. Text uses a cell marker instead. */
export function isCodeCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<Exclude<CellKind, 'text'>>} {
  const kind = readCellKind(cell);
  return kind !== undefined && kind !== 'text';
}

export function isTextCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'text'>} {
  return readCellKind(cell) === 'text';
}

export function isDataCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'data'>} {
  return readCellKind(cell) === 'data';
}

export function isQueryCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'query'>} {
  return readCellKind(cell) === 'query';
}

export function isWorkerCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'worker'>} {
  return readCellKind(cell) === 'worker';
}

export function isCompiledCell<T extends CellIdentity>(
  cell: T | undefined
): cell is T & {readonly language: LanguageOfKind<'compiled'>} {
  return readCellKind(cell) === 'compiled';
}

function readCellKind(cell: CellIdentity | undefined): CellKind | undefined {
  const language = cell?.language;
  if (language === undefined) {
    return undefined;
  }
  return (LANGUAGES as Readonly<Record<string, LanguageDefinition | undefined>>)[language]?.kind;
}
