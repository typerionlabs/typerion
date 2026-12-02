import type {CellEdit, CellSpan, ProblemFix} from '@typerionlabs/compiler';

import type {CellProblem} from '#/cellProblems.ts';
import type {EditHistoryGroup} from '#/editHistory.ts';
import type {CellLanguageService} from '#/types/language.ts';

/** Capabilities shared by a text editor and an editable data grid. */
export type CellSourceView = {
  readonly applyEdits: (edits: readonly CellEdit[], history?: EditHistoryGroup | 'skip') => void;
  /** Select quietly, or also focus and scroll to the span for an explicit navigation request. */
  readonly reveal: (span: CellSpan, intent: 'focus' | 'select', announcement?: string) => void;
  readonly focus: () => void;
  /**
   * Replaces the whole source with a version installed under the person, not their edit. It's kept out of
   * undo history, which starts afresh.
   */
  readonly replaceSource: (source: string) => void;
  /** The selection as offsets in the source, `from` its anchor and `to` its head, or none to restore. */
  readonly readSelection: () => CellSpan | undefined;
};

/** The source editor's connection to the notebook, independent of its editing surface. */
/** The notebook's sources, as a text cell offers them while a citation's key is typed. */
export type CitationSources = {
  readonly list: () => readonly {readonly key: string; readonly title: string}[];
  /** Adds an empty entry to the sources and returns its new key. */
  readonly add: () => string;
  /** The note ids the notebook's text cells define, which a `[^` completes. */
  readonly listNoteIds: () => readonly string[];
};

export type CellEditorLinks<View extends CellSourceView = CellSourceView> = {
  readonly onSourceChange: (source: string) => void;
  /** The Python line being typed, until typing pauses or the caret leaves it. */
  readonly onTypingLineChange?: (line: number | undefined) => void;
  readonly onRun: () => void;
  /** Runs a code cell and focuses its successor, adding one at the end. */
  readonly onRunAndAdvance?: () => void;
  readonly languageService: CellLanguageService | undefined;
  readonly onViewChange: (view: View | undefined) => void;
  /** Coordinates deferred source focus with the notebook. */
  readonly onFocusRequested?: () => void;
  /** Opens a source editor left unmounted by prose or a long notebook. */
  readonly subscribeToReveals?: (listener: () => void) => () => void;
  /** Applies one of a problem's fixes. Without it, a problem offers none. */
  readonly onApplyFix?: (problem: CellProblem, fix: ProblemFix) => void;
  /** The sources a text cell's citations complete from. Without it, a citation offers none. */
  readonly citations?: CitationSources;
};
