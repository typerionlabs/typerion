import type {CellLanguage} from '@typerionlabs/format/languages';

/*
 * Types.
 */

type ReaderLanguage = {
  readonly shouldDeferRecordedEngine: true | undefined;
  readonly canStopReader: true | undefined;
  readonly preloader: 'python' | undefined;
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
  lua: {shouldDeferRecordedEngine: true, canStopReader: true, preloader: undefined},
  r: {shouldDeferRecordedEngine: undefined, canStopReader: undefined, preloader: undefined},
  sql: {shouldDeferRecordedEngine: true, canStopReader: undefined, preloader: undefined}
} as const satisfies Readonly<Record<CellLanguage, ReaderLanguage>>;
