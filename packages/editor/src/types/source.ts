import type {CellEdit, CellSpan} from '@typerionlabs/compiler';

import type {CellLanguageService} from '#/types/language.ts';

/** Capabilities shared by a text editor and an editable data grid. */
export type CellSourceView = {
  readonly applyEdits: (edits: readonly CellEdit[]) => void;
  /** Select quietly, or also focus and scroll to the span for an explicit navigation request. */
  readonly reveal: (span: CellSpan, intent: 'focus' | 'select', announcement?: string) => void;
  readonly focus: () => void;
};

/** The source editor's connection to the notebook, independent of its editing surface. */
export type CellEditorLinks<View extends CellSourceView = CellSourceView> = {
  readonly onSourceChange: (source: string) => void;
  readonly onRun: () => void;
  readonly languageService: CellLanguageService | undefined;
  readonly onViewChange: (view: View | undefined) => void;
  /** Coordinates deferred source focus with the notebook. */
  readonly onFocusRequested?: () => void;
  /** Opens a source editor that prose currently leaves unmounted. */
  readonly subscribeToReveals?: (listener: () => void) => () => void;
};
