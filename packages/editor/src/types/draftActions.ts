import type {CellSpan} from '@typerionlabs/compiler';
import type {Notebook} from '@typerionlabs/format';
import type {ComponentType} from 'react';

import type {NotebookMode, PageAction} from '#/types/chrome.ts';
import type {ChangeAuthor, DraftIdentity, NotebookStore} from '#/types/host.ts';

/**
 * Its `errorCount` counts the compiler errors that stop a publish and diagrams that won't draw. Python
 * and Lua type findings stay out, as do prose findings the compiler never sees.
 * `isEveryErrorATypeError` says whether a type checker found each of them, so a host names them "type
 * errors" or "errors" as the run plan does. `checked` waits for both checks of the text as it stands.
 * `crashed` also covers a check that never answered, as when a checker died, stalled or couldn't load.
 * Its `cause` names which: the type checker, whose `message` is its own technical words, or the diagram
 * check, whose `message` is written for an author to read as is.
 */
export type DraftCheckReadiness =
  | {readonly kind: 'checking'}
  | {
      readonly kind: 'checked';
      readonly errorCount: number;
      readonly isEveryErrorATypeError: boolean;
      readonly notebookProblem: string | undefined;
    }
  | {
      readonly kind: 'crashed';
      readonly cause: 'type-checker' | 'diagram-check';
      readonly message: string;
    };

export type DraftRunReadiness = {
  readonly freshness: 'unrun' | 'stale' | 'current';
  /** Changed execution inputs, independently of whether the runtime was replaced. */
  readonly hasSourceChanges: boolean;
  /** Includes checking, admission and the admitted program's outstanding work. */
  readonly isPreparing: boolean;
  readonly running: readonly string[];
  readonly failed: readonly string[];
  readonly skipped: readonly string[];
  readonly unrun: readonly string[];
  readonly uncaught: string | undefined;
  readonly blockedReason: string | undefined;
};

export type DraftNotebookAccess = {
  readonly notebookId: string;
  /**
   * Reads source on demand, outside render, so typing never copies every cell. After the page has stopped
   * saving this draft, it throws "This draft is no longer active.", since what it would read is half one
   * version and half another.
   */
  readonly readNotebook: () => Notebook;
  readonly check: DraftCheckReadiness;
  readonly run: DraftRunReadiness;
  /** Waits for admission, not for cells to finish. Read `run` for their completion. */
  readonly runAll: () => Promise<void>;
  /** Reveals Edit and focuses the title without selecting text. */
  readonly focusTitle: () => void;
  /**
   * Applies a newer saved version in place, or answers `rebuild` for a change the open notebook can't take:
   * its import pins, the lock's kept fields or `[data]` table, or unknown front matter. With `by`, the
   * cells it changes say who saved it, for a short while.
   */
  readonly applySaved: (notebook: Notebook, by?: ChangeAuthor) => 'applied' | 'rebuild';
  /**
   * The person's place now: the scroll, the focused cell and its selection, and the mode. Reading it
   * changes nothing.
   */
  readonly readRestore: () => NotebookRestore;
};

/** The person's place in a notebook: the scroll, the focused cell and its selection, and the mode. */
export type NotebookRestore = {
  readonly scrollY: number;
  /**
   * The cell whose source had focus, its selection there, and the notebook's cell names in order then,
   * which say where focus goes if that cell is gone.
   */
  readonly focus?: {
    readonly cell: string;
    readonly selection: CellSpan;
    readonly cellNames: readonly string[];
  };
  readonly mode: NotebookMode;
};

/** Source and version confirmed by the draft's store, never a pending optimistic save. */
export type DraftSavedSnapshot = {
  readonly notebookId: string;
  readonly text: string;
  readonly version: string;
};

export type DraftActionApi = DraftNotebookAccess & {
  /** Rejects pending creation, conflict, refusal or failure. Returns only confirmed source and version. */
  readonly save: () => Promise<DraftSavedSnapshot>;
  /** The source and version this editor last had confirmed by its store. */
  readonly readSaved: () => DraftSavedSnapshot;
  /**
   * Replaces confirmed content after the host asks before discarding edits. The callback must compare
   * `expected.version` at its authoritative write boundary.
   */
  readonly replaceSaved: (
    replace: (expected: DraftSavedSnapshot) => Promise<{readonly version: string}>
  ) => Promise<void>;
};

export type DraftPanelProps = {
  readonly api: DraftActionApi;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
};

export type HistoryVersionSlotProps = {
  readonly draft: DraftIdentity;
  readonly versionId: string | undefined;
  /** Stable across preview, back and metadata refresh. Changes when History opens a new visit. */
  readonly visit: number;
};

export type DraftSlots = {
  /** Reserves the host's primary control before the notebook exposes an action API. */
  readonly pendingDraftAction?: (draft: DraftIdentity) => PageAction | undefined;
  /** Keeps an open host panel beside the pending notebook, without an action API or previous content. */
  readonly pendingDraftPanel?: ComponentType<{readonly draft: DraftIdentity; readonly onClose: () => void}>;
  /** The page trigger toggles `draftPanel`, whose mounted component keeps its state. */
  readonly draftAction?: (api: DraftActionApi, togglePanel: () => void) => PageAction | undefined;
  readonly draftPanel?: ComponentType<DraftPanelProps>;
  /** Passive first-line status. Its accessible name follows the row's visible words. */
  readonly historyVersionStatus?: ComponentType<HistoryVersionSlotProps>;
  /** A registered column reserves one icon width on every row, even when `render` returns nothing. */
  readonly historyVersionMarker?: {
    readonly checkHasColumn: (draft: DraftIdentity) => boolean;
    readonly render: ComponentType<HistoryVersionSlotProps>;
  };
  /** Names a version's place when its author was not recorded. */
  readonly historyVersionFallbackLabel?: (props: HistoryVersionSlotProps) => string | undefined;
  /** Additional plain text for the row's tooltip. Return `undefined` when there is no contribution. */
  readonly historyVersionTooltip?: (props: HistoryVersionSlotProps) => string | undefined;
  /**
   * A hook answering how the host refuses a notebook's text for its size, or `undefined` when the host
   * keeps no limit for the draft. The refusal is `undefined` while the text fits.
   */
  readonly useSizeRefusal?: (
    notebookId: string
  ) => ((text: string, notebook: Notebook) => string | undefined) | undefined;
};

/** The open editor's `DraftActionApi` for a notebook in a store, or `undefined` when none is open. */
export type OpenDraftAccess = (store: NotebookStore, notebookId: string) => DraftActionApi | undefined;
