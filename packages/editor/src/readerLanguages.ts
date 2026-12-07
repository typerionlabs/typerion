import type {CellLanguage, RuntimeLanguage} from '@typerionlabs/format/languages';

/*
 * Types.
 */

type ReaderLanguage = {
  readonly shouldDeferRecordedEngine: true | undefined;
  readonly canStopReader: true | undefined;
  readonly preloader: 'python' | 'lua' | undefined;
};

/*
 * Constants.
 */

/** Reader admission stays independent of editor grammars, completions and authoring actions. */
export const READING_LANGUAGES = {
  md: {shouldDeferRecordedEngine: undefined, canStopReader: undefined, preloader: undefined},
  data: {shouldDeferRecordedEngine: undefined, canStopReader: undefined, preloader: undefined},
  ts: {shouldDeferRecordedEngine: undefined, canStopReader: undefined, preloader: undefined},
  py: {shouldDeferRecordedEngine: true, canStopReader: true, preloader: 'python'},
  lua: {shouldDeferRecordedEngine: true, canStopReader: true, preloader: 'lua'},
  // R runs in a Worker, which the editor's Stop ends, yet read mode offers no Stop.
  r: {shouldDeferRecordedEngine: undefined, canStopReader: undefined, preloader: undefined},
  sql: {shouldDeferRecordedEngine: true, canStopReader: undefined, preloader: undefined}
} as const satisfies Readonly<Record<CellLanguage, ReaderLanguage>>;

/** Wire identities share their stored cells' admission and stopping policies. */
export const READING_RUNTIME_LANGUAGES = {
  typescript: READING_LANGUAGES.ts,
  python: READING_LANGUAGES.py,
  r: READING_LANGUAGES.r,
  lua: READING_LANGUAGES.lua,
  sql: READING_LANGUAGES.sql
} as const satisfies Readonly<Record<RuntimeLanguage, ReaderLanguage>>;
