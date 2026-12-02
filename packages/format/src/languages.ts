import type {LockEcosystem} from '#/types/notebook.ts';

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

/*
 * Helpers.
 */

/** Code fences include authored data. Text uses a cell marker instead. */
export function isCodeCell<T extends {readonly language: CellLanguage}>(
  cell: T
): cell is T & {readonly language: Exclude<CellLanguage, 'md'>} {
  return LANGUAGES[cell.language].kind !== 'text';
}
