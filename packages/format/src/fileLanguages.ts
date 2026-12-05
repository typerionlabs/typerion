import {CELL_LANGUAGES, LANGUAGES} from '#/languages.ts';
import type {CellLanguage} from '#/languages.ts';
import type {LockEcosystem, RuntimeCellLanguages} from '#/types/notebook.ts';

/*
 * Types.
 */

type FileLanguage = {
  readonly fenceTags: readonly string[];
  readonly fenceTag: string | undefined;
  readonly lockEcosystem: LockEcosystem | undefined;
};

/*
 * Constants.
 */

/** File parsing and dependency locks stay outside the reader's initial language metadata. */
export const FILE_LANGUAGES = {
  md: {fenceTags: [], fenceTag: undefined, lockEcosystem: undefined},
  data: {fenceTags: ['csv'], fenceTag: 'csv', lockEcosystem: undefined},
  ts: {fenceTags: ['ts', 'typescript'], fenceTag: 'ts', lockEcosystem: 'npm'},
  py: {fenceTags: ['python', 'py'], fenceTag: 'python', lockEcosystem: 'pypi'},
  r: {fenceTags: ['r'], fenceTag: 'r', lockEcosystem: 'cran'},
  lua: {fenceTags: ['lua'], fenceTag: 'lua', lockEcosystem: 'luarocks'},
  sql: {fenceTags: ['sql'], fenceTag: 'sql', lockEcosystem: undefined}
} as const satisfies Readonly<Record<CellLanguage, FileLanguage>>;

/** Text and data share the compiled wire identity, whose reverse lookup names its code language. */
export const CELL_LANGUAGE_BY_RUNTIME = /* @__PURE__ */ Object.fromEntries(
  /* @__PURE__ */ CELL_LANGUAGES.flatMap(language => {
    const definition = LANGUAGES[language];
    return definition.kind === 'text' || definition.kind === 'data'
      ? []
      : [[definition.runtimeName, language]];
  })
) as RuntimeCellLanguages;
