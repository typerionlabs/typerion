import {isAnyOf, SHOULD_AUTOBATCH} from '@reduxjs/toolkit';
import {useHotkey} from '@tanstack/react-hotkeys';
import type {CellEdit, CellSpan} from '@typerionlabs/compiler';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import {checkStopsPublish, checkStopsRun} from '@typerionlabs/compiler/run-problems';
import type {Cell, Notebook, ViewShell} from '@typerionlabs/format';
import type {DataSettings} from '@typerionlabs/format/data';
import {isDataCell, isTextCell} from '@typerionlabs/format/languages';
import type {NotebookText} from '@typerionlabs/format/notebook-text';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import type {
  ControlValue,
  FileAnswer,
  ReaderImports,
  RunCell,
  RuntimeHost,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import {announce, Button} from '@typerionlabs/ui';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {ComponentProps, MouseEvent, ReactNode, RefObject} from 'react';

import {ArticleHeading} from '#/ArticleHeading.tsx';
import {createCellAuthoring} from '#/cellAuthoring.ts';
import type {AuthoringPage, NotebookAuthoring} from '#/cellAuthoring.ts';
import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorView} from '#/cellEditorView.ts';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {CellList} from '#/CellList.tsx';
import {CELL_NAME_BUTTON_SELECTOR} from '#/CellNameEditor.tsx';
import {
  CHECK_DELAY_MS,
  checkIsTypeCheckerCode,
  computeCellProblems,
  contextualizeCellProblems,
  mergeCellProblems
} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {computeFigure, computeViewFrame, readFigure} from '#/cellRuntimeView.tsx';
import {CellView} from '#/CellView.tsx';
import {computeCheckedLockUpdates, keepCheckedDependencies} from '#/checkedDependencies.ts';
import {computeCheckLine} from '#/checkLine.ts';
import {appendEmptySource, computeNewSourceKey, listDefinedNoteIds} from '#/citationCompletion.ts';
import {DataCellBody} from '#/DataCellBody.tsx';
import type {PickOutcome} from '#/DataTable.tsx';
import {readPackageHover} from '#/dependencyRows.ts';
import {useDiagramProblems} from '#/diagramChecks.ts';
import type {DiagramGate} from '#/diagramChecks.ts';
import {deriveDraftReadiness, INITIAL_DRAFT_OBSERVATION, listEmptyCodeCells} from '#/draftReadiness.ts';
import type {DraftObservation} from '#/draftReadiness.ts';
import {DrawingDestinationProvider} from '#/drawingDestination.tsx';
import {attachEditHistories, joinDeferredHistory, rememberEditHistory} from '#/editHistory.ts';
import type {EditHistoryGroup} from '#/editHistory.ts';
import {EditorKeyboardHint} from '#/EditorKeyboardHint.tsx';
import {useEditor} from '#/EditorProvider.tsx';
import {createEditorRegistry, type EditorRegistry} from '#/editorRegistry.ts';
import {checkIsPageCovered} from '#/lib/appHotkeys.ts';
import {NOT_CARRIED} from '#/lib/carriedResults.ts';
import type {CarriedRun} from '#/lib/carriedResults.ts';
import {CHECK_STATUS_ROW_SIZE} from '#/lib/checkStatusRow.ts';
import {readPendingCopiedSizing} from '#/lib/copiedSizing.ts';
import {useDraftHeadingSnapshot} from '#/lib/draftHeading.ts';
import {useCellRunWithFileWait} from '#/lib/fileWait.ts';
import {forgetFreshNotebook, useIsFreshNotebook} from '#/lib/freshNotebooks.ts';
import {pinInstalledPackages} from '#/lib/pinInstalledPackages.ts';
import {createSourceEditorSpanMapper} from '#/lib/sourceCoordinates.ts';
import {TYPING_REGION} from '#/lib/typingRegion.ts';
import {NotebookArticle} from '#/NotebookArticle.tsx';
import {listSharedNames, listValueExports, useNotebookExports} from '#/notebookExports.ts';
import {NotebookHero} from '#/NotebookHero.tsx';
import {createNotebookLanguage} from '#/notebookLanguage.ts';
import type {LanguagePage} from '#/notebookLanguage.ts';
import {scrollClearOfOverlays} from '#/overlayClearance.ts';
import {readShownPackageCost} from '#/PackageCostNote.tsx';
import {applyProblemFix} from '#/problemFixes.ts';
import {useRPackageProblems} from '#/r/rPackageChecks.ts';
import {prepareArticleText} from '#/readerPreparation.ts';
import {readRunSources, restoreReaderState, runReaderProgram} from '#/readerProgram.ts';
import {changeReaderControl, matchRows, pickRows} from '#/readerSession.ts';
import type {LoadRecordedFigure} from '#/recordedFigures.ts';
import {
  adoptCarriedInputs,
  adoptRewrittenSources,
  prepareResultInputs,
  trackResultSources
} from '#/resultFreshness.ts';
import type {ResultInputs} from '#/resultFreshness.ts';
import {readRunAnnouncer} from '#/runAnnouncer.ts';
import type {RunSpeech} from '#/runAnnouncer.ts';
import {adoptRunSignatures, adoptTextExpressions, moveRunCellName, removeRunCell} from '#/runCellIdentity.ts';
import {holdFrozenRuns} from '#/runHolds.ts';
import {listCellsEditedSince, planRun} from '#/runPlan.ts';
import type {RunAdmission, RunPlan, RunTargets} from '#/runPlan.ts';
import {useRunRecordings} from '#/runRecordings.ts';
import {askToStop, holdForErrors, readPlannedSignatures} from '#/runStates.ts';
import type {CellRun, NotebookRun, RunSources} from '#/runStates.ts';
import {useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import {RuntimeFrame} from '#/RuntimeFrame.tsx';
import {RuntimeLoadProvider} from '#/runtimeLoadContext.tsx';
import {holdScroll, useSavedInstall} from '#/savedInstall.ts';
import {SourcesEditor} from '#/SourcesEditor.tsx';
import {useSqlQueryProblems} from '#/sqlQueryChecks.ts';
import type {SqlQueryProblems} from '#/sqlQueryChecks.ts';
import {
  cellEdited,
  cellSourceInstalled,
  checkLanded,
  notebookClosed,
  notebookOpened,
  renameRewritten,
  runBlocked,
  runStarted,
  selectCell,
  selectRunNotice
} from '#/state/cells.ts';
import type {CellEntry, CheckedCell, CheckSummary} from '#/state/cells.ts';
import {checkStarted} from '#/state/check.ts';
import {
  cranNeedsHeard,
  dependenciesChecked,
  packageVersionChosen,
  selectCheckWithPackageVersions,
  selectDependencies
} from '#/state/dependencies.ts';
import {
  cellAdded,
  cellFieldsChanged,
  cellShellChanged,
  cellSourceSet,
  dataCellChanged,
  listShapeCells,
  notebookLaidOut,
  packageLockUpdated,
  referencesChanged,
  selectRows,
  selectShape,
  summaryChanged,
  titleChanged
} from '#/state/notebook.ts';
import type {CellRow, NotebookShape} from '#/state/notebook.ts';
import {useEditorSelector, useEditorStore} from '#/state/store.ts';
import type {EditorDispatch, EditorState, EditorStore} from '#/state/store.ts';
import {
  createSelectNotebookText,
  selectPreparedTextCell,
  textPrepared,
  textUnprepared
} from '#/state/text.ts';
import {checkCanFollowTextAnchor} from '#/textAnchors.ts';
import type {NotebookMode, PageAction, PageFrameProps} from '#/types/chrome.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {DraftCheckReadiness, DraftNotebookAccess, NotebookRestore} from '#/types/draftActions.ts';
import type {DraftIdentity, NotebookChange, NotebookStore} from '#/types/host.ts';
import type {CellLanguageService} from '#/types/language.ts';
import type {ArticleCell, ArticleProblems, ArticleText, ReaderRuntime} from '#/types/reader.ts';
import type {CellEditorLinks, CitationSources} from '#/types/source.ts';
import {useNotebookDownload} from '#/useNotebookDownload.tsx';
import {useNotebookRuntime} from '#/useNotebookRuntime.ts';
import {useRunAllAction} from '#/useRunAllAction.ts';
import {ViewCellEditors} from '#/ViewCellEditors.tsx';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** Automatic changes stay quiet beside an explicit Run request. */
type RunTrigger = 'press' | 'load' | 'edit';

type RunRequest = {
  pressedIn: string | undefined;
  trigger: RunTrigger;
  /** Automatic targets accumulate beside the latest manual press. */
  targets: Set<string>;
};

type NotebookCheck = {
  readonly notebook: Notebook;
  readonly editCount: number;
  readonly pending: Promise<CheckOutcome>;
  /** Whether the checker answered, once it has settled. A run never reuses an unanswered check. */
  answer: 'answered' | 'unanswered' | undefined;
  plan?: Promise<RunPlan>;
  runSources: Promise<RunSources> | undefined;
};

/** What changed the notebook: the author, or what a run found for a cell's file. */
export type NotebookEditKind = 'edit' | 'recording';

type NotebookChecking = {
  latest: NotebookCheck | undefined;
  /**
   * The value names each cell and imported notebook shares, by address, from the newest check that landed.
   */
  sharedNames: ReadonlyMap<string, readonly string[]>;
  timer: number | undefined;
  dataRunTimer: number | undefined;
  editedDataCellIds: Set<string>;
  heldDataTargets: Set<string>;
  editCount: number;
  lastEditByCell: Map<string, number>;
  isOpen: boolean;
  /** How many times the view has opened, so a run asked for before the last opening says nothing. */
  openings: number;
  running: (RunRequest & {readonly promise: Promise<void>}) | undefined;
  restoringCells: Set<string>;
  /**
   * Cells a rename moved in the runtime with their results, which take what they'd run with now as
   * what they last ran with when the next run admits their new code.
   */
  rekeyedCells: Set<string>;
  /** The cells a rename could keep as it began, so the readers it rewrites among them keep their results. */
  renameUnedited: ReadonlySet<string>;
  restoreRuntime: RuntimeHost | undefined;
  presentation: NotebookMode;
  hasReaderActivity: boolean;
  retiredPreviewCells: Set<string>;
  admittedRuntime: RuntimeHost | undefined;
  admittedNames: ReadonlySet<string>;
  admittedCells: readonly RunCell[];
  lastRunEditCount: number | undefined;
  /** Each cell list a run's recording made, to the list it was made from, which a preview still matches. */
  recordedRows: WeakMap<NotebookShape['rows'], NotebookShape['rows']>;
};

type StartCheckedRun = (
  checked: NotebookCheck,
  plan: RunPlan,
  sources: RunSources,
  request: RunRequest,
  pressedReason: string | undefined
) => Promise<void>;

type DraftObserver = {
  readonly observation: DraftObservation;
  readonly edit: (revision: number) => void;
  readonly settle: (
    checked: NotebookCheck,
    outcome: CheckOutcome,
    summary: CheckSummary,
    runtime: RuntimeHost | undefined
  ) => void;
  readonly admit: (admission: Omit<NonNullable<DraftObservation['admission']>, 'frameKey'>) => void;
  readonly prepare: (pending: Promise<void>, checkIsCurrent: () => boolean) => void;
  readonly retry: (frameKey: number) => void;
};

type NotebookFrameProps = {
  readonly frame: PageFrameProps;
  readonly renderFrame: (frame: PageFrameProps, access?: DraftNotebookAccess) => ReactNode;
  readonly runs: RunStore;
  readonly frameKey: number;
  readonly notebookId: string;
  readonly readNotebook: () => Notebook;
  readonly runAll: () => Promise<void>;
  readonly focusTitle: () => void;
  readonly applySaved: DraftNotebookAccess['applySaved'];
  readonly readRestore: DraftNotebookAccess['readRestore'];
  readonly diagrams: DiagramGate;
};

type TextCellProblems = {
  readonly source: string;
  readonly problems: readonly CellProblem[];
};

/** What the editor's own checks found, across the notebook, as each cell shows it. */
type ShownAdditions = {
  readonly text: NotebookText | undefined;
  readonly queryProblems: ReadonlyMap<string, SqlQueryProblems>;
  readonly packageProblems: ReadonlyMap<string, TextCellProblems>;
  readonly diagramProblems: ReadonlyMap<string, TextCellProblems>;
};

/**
 * Problems from other than the compiler, each with the source it read. The query's, the packages' and
 * the diagrams' are underlined.
 */
type AddedProblems = {
  readonly prose: TextCellProblems | undefined;
  readonly query: SqlQueryProblems | undefined;
  readonly packages: TextCellProblems | undefined;
  readonly diagrams: TextCellProblems | undefined;
};

type SourceNavigation = {
  readonly editors: EditorRegistry;
  source: string;
  text: NotebookText | undefined;
  view: CellEditorView | undefined;
  pendingKey: string | undefined;
  isCurrent: boolean;
};

type CellRuntimeActions = {
  readonly onStop: () => void;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
  readonly onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  readonly onRedrawChart: RuntimeHost['redrawChart'];
  readonly onInspectValue: RuntimeHost['inspectValue'];
  readonly onPickRows: (rowIds: readonly string[]) => PickOutcome;
  readonly onMatchRows: (match: TableMatch) => PickOutcome;
  readonly onLoadFigure: LoadRecordedFigure | undefined;
};

type NotebookCellProps = {
  row: CellRow;
  /** What a new author is offered: the example to accept, and whether its output says how to run it. */
  hints: {readonly example: (() => void) | undefined; readonly runHint: 'shown' | 'hidden'};
  mode: NotebookMode;
  readSource: () => string;
  /** Edits from a source surface that isn't one cell's code: a data cell's grid, or a view's shell. */
  sourceChanges: SourceChanges;
  onRevealProblem: (problem: CellProblem) => void;
  onRevealCellError: (cellName: string) => void;
  runs: RunStore;
  /** Where this notebook is reached: the origin its code runs on, and the address importers name it by. */
  notebookAddresses: {
    /** The sandbox the cell's view and figure frames load from. */
    readonly sandboxOrigin: string;
    /** The address another notebook imports this one by, or `undefined` for one with none. */
    readonly specifier: string | undefined;
  };
  runtimeKey: number;
  links: CellEditorLinks;
  authoring: CellAuthoring;
  /** Problems from other than the compiler, such as prose's and the query's, each with the source it read. */
  addedProblems: AddedProblems;
  text: {
    marks: TextMarks;
    prepared: PreparedTextTemplate | undefined;
    onTemplateChange: (template: PreparedTextTemplate | undefined) => void;
  };
  runtimeActions: CellRuntimeActions;
};

type SourceChanges = {
  readonly onData: (source: string, settings: DataSettings) => void;
  readonly onShell: (part: keyof ViewShell, text: string) => void;
};

type ArticleSnapshot = {
  readonly cells: readonly ArticleCell[];
  readonly text: ArticleText;
  readonly problems: ArticleProblems;
  readonly imports: ReaderImports | undefined;
};

type PresentationHandoff = {
  /** The shown presentation, then the one preparing behind it while they change. */
  readonly versions: readonly (ArticleSnapshot | undefined)[];
  readonly isChanging: boolean;
  readonly destination: RefObject<HTMLDivElement | null>;
  readonly shownMode: NotebookMode;
};

type PresentationPage = {
  readonly notebookId: string;
  readonly notebookStore: NotebookStore;
  readonly store: EditorStore;
  readonly checking: RefObject<NotebookChecking>;
  readonly runtime: RefObject<RuntimeHost | undefined>;
  readonly runs: RunStore;
  readonly listRef: RefObject<HTMLElement | null>;
  readonly retireSavedCells: () => void;
  readonly templates: RefObject<Map<string, PreparedTextTemplate>>;
  readonly readNotebook: () => Notebook;
  readonly runNotebook: (trigger: 'load' | 'edit', targets: readonly string[]) => Promise<void>;
  readonly mode: NotebookMode;
  readonly setMode: (mode: NotebookMode) => void;
  readonly onAdmissionChange: (mode: NotebookMode) => void;
};

/*
 * Constants.
 */

/** A paste or quick edits share one data run after their last change. */
const DATA_EDIT_RUN_DEBOUNCE_MS = 300;

const SPEECH_BY_TRIGGER: Readonly<Record<RunTrigger, RunSpeech>> = {
  press: 'summary',
  edit: 'silent',
  load: 'silent'
};

const NO_AUTOMATIC_TARGETS: readonly string[] = [];

const NO_PROBLEMS: readonly CellProblem[] = [];
/** Where a cell with no error left to show takes the focus. */
const CELL_START: CellSpan = {from: 0, to: 0};
const NO_RUN_SOURCES: RunSources = new Map();
const NO_ADMITTED_NAMES: ReadonlySet<string> = new Set();
const NO_ADMITTED_CELLS: readonly RunCell[] = [];
const UNCHECKED_CELL = {
  checked: undefined,
  runBlock: undefined,
  changeMark: undefined,
  isEditedSinceRun: false,
  valueExports: undefined
} as const;

/** Resolving a package lock keeps the captured author's draft unchanged. */
const PREVIEW_DRAFT_FIELDS = [
  'notebookId',
  'title',
  'summary',
  'preview',
  'references',
  'rows',
  'highestIssued',
  'nextRow',
  'openingRowIds'
] as const satisfies readonly Exclude<keyof NotebookShape, 'lock'>[];

/** What Preview says while the editor holds edits made after it. */
const STALE_PREVIEW = 'This notebook changed after this preview was made.';

/** The `target` a new tab opens in, apart from this one, which stays on the notebook being edited. */
const NEW_TAB = '_blank';

const SOURCE_FOCUS_OWNER = Symbol('Notebook sources');
const FOCUS_GESTURE_CAPTURE = {capture: true} as const;

/*
 * Components.
 */

/**
 * A notebook's cells, checked as they're edited and run in the notebook's own sandbox. Runtime values
 * stay in the runtime: the view keeps only what it reports.
 */
export function NotebookView({
  notebookId,
  notebookStore,
  readOpeningVersion,
  opening,
  notices,
  onEdit,
  renderFrame,
  restore
}: {
  readonly notebookId: string;
  readonly notebookStore: NotebookStore;
  /** The version of the opening this page renders, which a file read is bound to. */
  readonly readOpeningVersion: () => string;
  /**
   * The notebook and trusted prose as opened, before the store and editors take ownership, with the
   * results a copy carried from its source's record, which show until its runs replace them.
   */
  readonly opening: {readonly notebook: Notebook; readonly text: ArticleText; readonly carried?: CarriedRun};
  /** What the page says of its saves, under the title. */
  readonly notices: ReactNode;
  /**
   * An edit, or a run's recording, which only an edited notebook keeps. `readNotebook` reads the whole
   * notebook, which waits until it's needed.
   */
  readonly onEdit: (readNotebook: () => Notebook, change?: NotebookEditKind) => void;
  /** The page owns its frame. The notebook supplies its live heading, actions and body. */
  readonly renderFrame: (frame: PageFrameProps, access?: DraftNotebookAccess) => ReactNode;
  /** What a rebuild under the person restores once: their scroll, focused cell and selection, and mode. */
  readonly restore?: NotebookRestore;
}) {
  const {notebook, text: preparedText, carried = NOT_CARRIED} = opening;
  const {
    host,
    checker,
    store,
    editors,
    mode,
    setMode,
    readerRunId,
    setReaderRunId,
    templatesRef,
    sourcesRef,
    checkingRef,
    language,
    isFresh,
    example
  } = useNotebookOpening(notebook, preparedText.templates, {notebookStore, notebookId});
  const {dispatch} = store;
  const sandboxOrigin = host.sandboxOrigin(notebookId, notebookStore);
  const specifier = host.notebookSpecifier?.(notebookId, notebookStore);
  const readDataFile = (sha256: string): Promise<FileAnswer> =>
    notebookStore.readFile(notebookId, readOpeningVersion(), sha256);
  const runtimeSession = useNotebookRuntime(
    sandboxOrigin,
    host.sandboxSeparation,
    mode,
    host.packageStores,
    readDataFile,
    {
      pin: pinInstalledPackages,
      dispatch,
      readNotebook: () => readNotebook(),
      onEdit,
      checkIsOpen: () => checkingRef.current.isOpen,
      hearNeeds: needs => dispatch(cranNeedsHeard(needs))
    },
    carried.run,
    host.runtimeFilesOrigin
  );
  const {
    hero,
    rows,
    text,
    queryProblems,
    packageProblems,
    diagramProblems,
    diagramGate,
    references,
    preview,
    openingId,
    sourceNavigation
  } = useNotebookDocument(
    {notebookId, store: notebookStore},
    notebook,
    editors,
    runtimeSession.runtimeRef,
    mode,
    preparedText.notebook
  );
  const {
    runs,
    runtimeRef,
    frameRef,
    frameKey,
    recoveryKey,
    restartRuntime,
    listRef,
    queryTable,
    redrawChart,
    inspectValue,
    onStopCell,
    onControlChange,
    onPickRows,
    onMatchRows
  } = runtimeSession;
  const draft = useDraftObservation();

  const readNotebook = (): Notebook => {
    const shape = selectShape(store.getState(), notebookId);
    const owned = shape?.openingId === openingId ? shape : undefined;
    return composeNotebook(notebook, owned, sourcesRef.current);
  };

  const readCurrentRows = (): readonly CellRow[] | undefined =>
    readOpenRows(store.getState(), notebookId, checkingRef.current);

  const checkNow = (): NotebookCheck => {
    const checking = checkingRef.current;
    window.clearTimeout(checking.timer);
    checking.timer = undefined;
    const snapshot = readNotebook();
    runs.update(current => trackResultSources(current, snapshot.cells));
    const sources = new Map(snapshot.cells.map(cell => [cell.name, cell.source]));
    const {openings} = checking;
    if (!checkReadsSameInputs(checking.latest?.notebook, snapshot)) {
      dispatch(checkStarted());
    }
    const pending = checker.check(snapshot);
    const checked: NotebookCheck = {
      notebook: snapshot,
      editCount: checking.editCount,
      pending,
      answer: undefined,
      runSources: undefined
    };
    checking.latest = checked;
    void pending.then(outcome => {
      checked.answer = outcome.kind === 'unanswered' ? 'unanswered' : 'answered';
      if (checking.isOpen && checking.openings === openings && checking.latest === checked) {
        const summary = summarizeCheck(outcome);
        checking.sharedNames = listSharedNames(outcome);
        draft?.settle(checked, outcome, summary, runtimeRef.current);
        dispatch(
          checkLanded({
            cells: placeProblems(outcome, sources),
            summary,
            valueExports: listValueExports(outcome)
          })
        );
        if (checking.editCount === checked.editCount) {
          keepCheckedDependencies(dispatch, outcome);
        }
        const updates = computeCheckedLockUpdates(snapshot.lock, outcome);
        if (updates !== undefined && checking.editCount === checked.editCount) {
          dispatch(packageLockUpdated(updates));
          onEdit(readNotebook);
        }
      }
    });
    return checked;
  };

  /** Saves the notebook, and checks it once typing pauses. */
  const noteCellsChange = (): void => {
    const checking = checkingRef.current;
    presentation.noteEdit();
    checking.editCount += 1;
    dispatch(dependenciesChecked(undefined));
    draft?.edit(checking.editCount);
    window.clearTimeout(checking.timer);
    checking.timer = window.setTimeout(() => void checkNow(), CHECK_DELAY_MS);
    onEdit(readNotebook);
  };

  /**
   * Keeps a run's recording in the cell and checks it. It is no edit by the author, so it leaves the
   * edit count and an open preview alone, and the host saves it only beside an edit.
   */
  const noteRecording = (rowId: string, cell: Cell): void => {
    const checking = checkingRef.current;
    const before = selectShape(store.getState(), notebookId)?.rows;
    // Keep every recording readable immediately without redrawing the notebook for each result.
    dispatch({...cellFieldsChanged({id: rowId, cell}), meta: {[SHOULD_AUTOBATCH]: true}});
    const after = selectShape(store.getState(), notebookId)?.rows;
    if (before !== undefined && after !== undefined && after !== before) {
      checking.recordedRows.set(after, before);
    }
    // Run results must not keep postponing a paused source edit's check.
    if (checking.timer === undefined) {
      checking.timer = window.setTimeout(() => void checkNow(), CHECK_DELAY_MS);
    }
    onEdit(readNotebook, 'recording');
  };

  const publishText = (row: CellRow, template: PreparedTextTemplate | undefined): void => {
    if (!checkingRef.current.isOpen) {
      return;
    }
    publishCurrentText(
      store.getState(),
      dispatch,
      notebookId,
      row,
      sourcesRef.current,
      template,
      templatesRef.current
    );
  };

  const revealCell = (cellName: string, span: CellSpan): void => {
    if (editors.reveal(cellName, span) === 'waiting') {
      findCellRow(listRef.current, cellName)?.scrollIntoView({block: 'center'});
    }
  };

  /** @sideEffect Focuses the cell's first error, or its start once it has none left. */
  const revealCellError = (cellName: string): void => {
    const shownRows = rows.filter(candidate => candidate.cell.name === cellName);
    const added = {text, queryProblems, packageProblems, diagramProblems};
    const [firstError] = readShownErrors(
      shownRows,
      store.getState().cells.entities,
      added,
      runs.read().cells
    );
    const span = firstError === undefined ? CELL_START : {from: firstError.from, to: firstError.to};
    revealCell(cellName, span);
  };

  const handleSourceChange = (cellName: string, source: string): void => {
    sourcesRef.current.set(cellName, source);
    noteCellEdit(cellName);
  };

  /** Marks the cell edited since its run, and saves and checks the notebook. */
  const noteCellEdit = (cellName: string): void => {
    const checking = checkingRef.current;
    checking.lastEditByCell.set(cellName, checking.editCount + 1);
    dispatch(cellEdited(cellName));
    noteCellsChange();
  };

  /** Edits a cell from outside its editor, through the editor when it's there, so its undo keeps them. */
  const editCell = (
    cellName: string,
    edits: readonly CellEdit[],
    history?: EditHistoryGroup | 'skip'
  ): void => {
    const currentRows = readCurrentRows();
    if (currentRows === undefined) {
      return;
    }
    const row = currentRows.find(candidate => candidate.cell.name === cellName);
    if (row === undefined) {
      return;
    }
    const group = typeof history === 'object' ? history : undefined;
    rememberEditHistory(headingHistory.current, row.id, group);
    const view = editors.find(cellName);
    if (view !== undefined) {
      view.applyEdits(edits, history);
      return;
    }
    const source = sourcesRef.current.get(cellName);
    if (source === undefined) {
      return;
    }
    const edited = applyCellEdits(source, edits);
    if (group !== undefined) {
      joinDeferredHistory(
        group,
        createDeferredCellSource(row.id, source, edited, {
          readRows: readCurrentRows,
          sources: sourcesRef.current,
          edit: editCell
        })
      );
      pendingHistory.current.set(row.id, [...(pendingHistory.current.get(row.id) ?? []), group]);
    }
    setSource(row, edited);
  };

  /** Sets the source of a cell whose editor isn't mounted. */
  const setSource = (row: CellRow, source: string): void => {
    dispatch(cellSourceSet({id: row.id, source}));
    handleSourceChange(row.cell.name, source);
  };

  const prepareNodeNavigation: LanguagePage['prepareNodeNavigation'] = () =>
    prepareNodeDefinition(host.paths.node);

  const readCellName = (cellId: string): string | undefined =>
    readCurrentRows()?.find(row => row.id === cellId)?.cell.name;

  const languagePage: LanguagePage = {
    readNotebook,
    readPackageHover: (cell, source, offset) => {
      const state = store.getState();
      const lock = state.notebook.lock ?? opening.notebook.lock;
      return readPackageHover(lock, selectDependencies(state), cell, source, offset);
    },
    openPackage: selection => dispatch(packageVersionChosen(selection)),
    editCell,
    reveal: revealCell,
    readCellName,
    readSharedNames: specifier => checkingRef.current.sharedNames.get(specifier),
    readFrameColumns: async (cellName, exportName, language) => {
      const run = runs.read().cells.get(cellName);
      const columns = run?.exports.find(entry => entry.name === exportName)?.columns;
      if (columns !== undefined) {
        return {names: columns, isStale: run?.outdated !== undefined};
      }
      if (language !== 'lua') {
        return undefined;
      }
      const runtime = runtimeRef.current;
      const names = await runtime?.readExportColumns(cellName, exportName);
      if (runtime !== runtimeRef.current || names === undefined) {
        return undefined;
      }
      return {names, isStale: runs.read().cells.get(cellName)?.outdated !== undefined};
    },
    askR: (cellName, question, options) =>
      runtimeRef.current?.askR(cellName, question, options) ?? Promise.resolve(undefined),
    prepareNodeNavigation
  };
  useEffect(() => language.attach(languagePage));

  /** Whether a rename can keep the cell's run: it ran, isn't running, and is unedited since. */
  const checkCanRekey = (cellName: string): boolean =>
    checkIsSettled(runs.read().cells.get(cellName)) &&
    selectCell(store.getState(), cellName)?.isEditedSinceRun === false;
  /** A cell the runtime let go of on its rename runs again under its new name if it was current. */
  const rerunRetired = (cellName: string): void => {
    const run = runs.read().cells.get(cellName);
    if (
      mode === 'edit' &&
      run !== undefined &&
      run.status !== 'idle' &&
      run.outdated === undefined &&
      selectCell(store.getState(), cellName)?.isEditedSinceRun === false
    ) {
      void runNotebook(undefined, 'edit', [cellName]);
    }
  };

  const retireCellRuntime = (cellName: string): void => {
    runs.update(current => removeRunCell(current, cellName));
    readRunAnnouncer(runs).forget([cellName]);
    runtimeRef.current?.dropCells([cellName]);
  };
  const retireSavedCells = (): void => {
    for (const name of checkingRef.current.retiredPreviewCells) {
      retireCellRuntime(name);
    }
    checkingRef.current.retiredPreviewCells.clear();
  };

  const authoringPage: AuthoringPage = {
    notebookId,
    readState: () => store.getState(),
    dispatch,
    readSource: cellName => sourcesRef.current.get(cellName),
    writeSource: (cellName, source) => {
      if (source !== undefined) {
        sourcesRef.current.set(cellName, source);
        return;
      }
      sourcesRef.current.delete(cellName);
      templatesRef.current.delete(cellName);
      checkingRef.current.restoringCells.delete(cellName);
      checkingRef.current.heldDataTargets.delete(cellName);
      const pending = checkingRef.current.running;
      pending?.targets.delete(cellName);
      if (pending?.pressedIn === cellName) {
        pending.pressedIn = undefined;
        pending.trigger = 'edit';
      }
      const rows = readCurrentRows();
      for (const cellId of checkingRef.current.editedDataCellIds) {
        if (!rows?.some(row => row.id === cellId)) {
          checkingRef.current.editedDataCellIds.delete(cellId);
        }
      }
      if (mode === 'read') {
        checkingRef.current.retiredPreviewCells.add(cellName);
        return;
      }
      retireCellRuntime(cellName);
    },
    moveCellName: (from, to) => {
      const checking = checkingRef.current;
      moveKey(sourcesRef.current, from, to);
      moveKey(checking.lastEditByCell, from, to);
      moveRunTargetName(checking, from, to);
      moveKey(templatesRef.current, from, to);
      checking.renameUnedited = new Set(
        Object.values(store.getState().cells.entities).flatMap(cell =>
          cell !== undefined && checkCanRekey(cell.name) ? [cell.name] : []
        )
      );
      const isRekeyed = checkCanRekey(from) && runtimeRef.current?.renameCell(from, to) === true;
      const wasRestoring = checking.restoringCells.delete(from);
      checking.rekeyedCells.delete(from);
      if (isRekeyed) {
        if (wasRestoring) {
          checking.restoringCells.add(to);
        }
        checking.rekeyedCells.add(to);
      } else {
        checking.restoringCells.add(to);
        runtimeRef.current?.dropCells([from]);
      }
      runs.update(current => moveRunCellName(current, from, to, isRekeyed ? 'rekeyed' : 'retired'));
      readRunAnnouncer(runs).forget([from, to]);
      editors.rename(from, to);
    },
    editCell,
    checkIsInError: cellName =>
      checkHasTypeError(store.getState(), cellName) || runs.read().cells.get(cellName)?.status === 'failed',
    noteCellsChange,
    finishRename: (cellName, rewritten) => {
      const checking = checkingRef.current;
      if (!checking.rekeyedCells.has(cellName)) {
        rerunRetired(cellName);
        return;
      }
      const kept = rewritten.filter(name => checking.renameUnedited.has(name));
      // The rename's own history step reaches the renamed cell's editor, which isn't an edit of its code.
      checking.lastEditByCell.delete(cellName);
      for (const name of kept) {
        checking.lastEditByCell.delete(name);
        checking.rekeyedCells.add(name);
      }
      dispatch(renameRewritten([cellName, ...kept]));
      if (kept.length > 0) {
        const cells = readNotebook().cells;
        runs.update(current => adoptRewrittenSources(current, cells, kept));
        const texts = cells.filter(cell => kept.includes(cell.name) && isTextCell(cell));
        if (texts.length > 0) {
          void readRunSources(texts, templatesRef.current).then(sources =>
            runs.update(current => adoptTextExpressions(current, sources))
          );
        }
      }
      // The runtime takes the new names and the readers' new code, and runs nothing.
      void runNotebook(undefined, 'edit', []);
    },
    noteNotebookChange: () => onEdit(readNotebook),
    focusCell: cellName =>
      editors.focusOnLoad(cellName, undefined, () => {
        requestAnimationFrame(() => {
          const source = findCellRow(listRef.current, cellName)?.querySelector(
            '[data-cell-editor], [role="grid"]'
          );
          if (source?.contains(document.activeElement) === true) {
            scrollClearOfOverlays(source.ownerDocument, source.getBoundingClientRect());
          }
        });
      })
  };
  // Made as each change starts, never in a render, since it reaches the page's live text.
  const authoring = (): NotebookAuthoring => createCellAuthoring(authoringPage);

  const changeHero = (change: ReturnType<typeof titleChanged | typeof summaryChanged>): void => {
    dispatch(change);
    onEdit(readNotebook);
  };

  const startCheckedRun: StartCheckedRun = async (checked, plan, sources, request, pressedReason) => {
    const checking = checkingRef.current;
    const runtime = runtimeRef.current;
    const active = checking.running ?? request;
    const reason = computeBlockedReason(plan, runtime, readNoticeForm(active));
    retainDataHeldTargets(checking, checked.notebook, plan, active);
    const admitted = readRunAdmission(plan);
    const admission =
      admitted === undefined
        ? undefined
        : await holdFrozenRuns(admitted, runtimeSession.runningRecord.readFrozenCells());
    let reportedReason = reason;
    if (admission !== undefined && runtime !== undefined) {
      const runId = await startAdmittedRun(checked, admission, sources, active, runtime, pressedReason);
      if (runId === undefined) {
        return;
      }
      reportedReason ??= pressedReason;
    }
    if (reportedReason !== undefined && active.trigger === 'press') {
      dispatch(runBlocked({cellName: active.pressedIn, reason: reportedReason}));
      const errors = readShownErrors(
        selectRows(store.getState()),
        store.getState().cells.entities,
        {text, queryProblems, packageProblems, diagramProblems},
        runs.read().cells
      );
      announce(describeBlockedRun(plan, reportedReason, errors));
    }
  };

  const checkCanAdmitRun = (checked: NotebookCheck, runtime: RuntimeHost): boolean =>
    checkingRef.current.isOpen &&
    checked.editCount === checkingRef.current.editCount &&
    runtimeRef.current === runtime;

  /** @sideEffect Starts a run the check admitted, and records it unless the runtime refuses it. */
  const startAdmittedRun = async (
    checked: NotebookCheck,
    plan: RunAdmission,
    sources: RunSources,
    active: RunRequest,
    runtime: RuntimeHost,
    pressedReason: string | undefined
  ): Promise<number | undefined> => {
    const resultInputs = await prepareResultInputs(plan.cells, checked.notebook.cells);
    adoptCarriedRun(runs, resultInputs, carried.sources);
    if (!checkCanAdmitRun(checked, runtime)) {
      return undefined;
    }
    const checking = checkingRef.current;
    const executed = new Set(plan.executed);
    const state = store.getState();
    const retained = plan.cells.flatMap(cell =>
      !executed.has(cell.name) && selectCell(state, cell.name)?.isEditedSinceRun ? [cell.name] : []
    );
    const restore = checking.restoreRuntime === runtime ? 'all' : checking.restoringCells;
    const previous = runs.read();
    const cells = restoreReaderState(runtime, plan.cells, previous, restore);
    const admission = checking.presentation === 'read' && active.trigger === 'load' ? 'near' : 'all';
    const runId = runReaderProgram(
      runtimeSession,
      cells,
      plan.moduleUrlByPackage,
      sources,
      admission,
      plan.imports,
      notebookId,
      checked.notebook.lock.data,
      plan.satOut,
      {
        cells: plan.executed,
        signatureByCell: plan.signatureByCell,
        resultInputs
      }
    );
    if (runId === undefined) {
      return;
    }
    adoptRekeyedSignatures(
      checking,
      runs,
      plan,
      name => !executed.has(name) && selectCell(state, name)?.isEditedSinceRun === false
    );
    const speech = readRunSpeech(active, pressedReason);
    readRunAnnouncer(runs).expect({
      runId,
      speech,
      cellName: active.pressedIn,
      cellNames: new Set(checked.notebook.cells.map(cell => cell.name))
    });
    dispatch(
      runStarted({
        edited: [...retained, ...listCellsEditedSince(checking.lastEditByCell, checked.editCount)],
        executed: plan.executed,
        report:
          active.trigger === 'edit' && (plan.satOut.length > 0 || plan.executed.length < plan.cells.length)
            ? 'preserve-unexecuted'
            : 'reset'
      })
    );
    consumeDataTargets(checking, executed, readCurrentRows(), checked.editCount);
    runs.update(current => holdForErrors(current, plan.waitingOnByCell));
    recordRunAdmission(checking, runtime, plan, checked.editCount);
    draft?.admit({
      revision: checked.editCount,
      runId,
      scope: admission,
      signatureByCell: plan.signatureByCell,
      previous: previous.cells
    });
    setReaderRunId(runId);
    return runId;
  };

  function readRunSpeech(active: RunRequest, pressedReason: string | undefined): RunSpeech {
    if (pressedReason !== undefined) {
      return 'silent';
    }
    if (active.trigger === 'press' && active.pressedIn === undefined) {
      return 'batch';
    }
    return SPEECH_BY_TRIGGER[active.trigger];
  }

  /** A cell press replaces its changed inputs and readers. Run all deliberately replaces every body. */
  const runNotebook = async (
    pressedIn: string | undefined,
    trigger: RunTrigger,
    targets: readonly string[] = NO_AUTOMATIC_TARGETS
  ): Promise<void> => {
    const checking = checkingRef.current;
    const {openings} = checking;
    const choice = pressedIn === undefined ? 'every cell' : [pressedIn];
    const finishPreparing =
      trigger === 'press' ? beginPressedRun(runs, readNotebook().cells, pressedIn) : undefined;
    try {
      await runtimeSession.runningRecord.prepareRun(trigger === 'press' ? choice : 'automatic');
      if (!checkIsOpeningCurrent(checking, openings)) {
        return;
      }
      const wasPreparing = checking.running !== undefined;
      const promise = requestNotebookRun(
        checking,
        pressedIn,
        trigger,
        checkNow,
        startCheckedRun,
        runs,
        targets
      );
      if (!wasPreparing) {
        draft?.prepare(promise, () => checking.isOpen && checking.openings === openings);
      }
      await promise;
    } finally {
      finishPreparing?.();
    }
  };
  const presentation = useNotebookPresentation({
    notebookId,
    notebookStore,
    store,
    checking: checkingRef,
    runtime: runtimeRef,
    runs,
    listRef,
    retireSavedCells,
    templates: templatesRef,
    readNotebook,
    runNotebook: (trigger, targets) => runNotebook(undefined, trigger, targets),
    mode,
    setMode,
    onAdmissionChange: next => changeRuntimePresentation(checkingRef.current, runtimeRef.current, next)
  });
  useRunRecordings({runs, frameKey, readNotebook, readRows: readCurrentRows, noteRecording});
  const {handoff} = presentation;

  const {titleRef, focusTitle} = useTitleFocus(
    {mode, shownMode: handoff.shownMode},
    presentation.onModeChange,
    checkingRef
  );
  const pageActions = useNotebookActions(
    readNotebook,
    () => void runNotebook(undefined, 'press'),
    runs,
    mode
  );

  // The cells' chrome starts afresh with each notebook, before its first check lands.
  const {pendingHistory, headingHistory} = useNotebookLifetime(
    checkingRef,
    editors,
    dispatch,
    () => {
      publishNotebookOpening(store, notebookId, openingId, notebook, preparedText);
      focusFreshNotebook(isFresh, {notebookStore, notebookId, notebook, editors});
      // A new notebook waits for its author's Run, even if an example arrives during its first check.
      if (isFresh) {
        checkNow();
        return;
      }
      void runNotebook(undefined, 'load');
    },
    {
      key: recoveryKey,
      run: () => {
        checkingRef.current.restoreRuntime = runtimeRef.current;
        draft?.retry(frameKey);
        void runNotebook(undefined, 'load');
      }
    },
    {list: listRef, readRows: readCurrentRows}
  );
  // After the opening's effects, so a rebuild's restore finds this notebook open.
  const {applySaved, readRestore} = useSavedInstall(
    {
      notebook,
      readNotebook,
      readRows: readCurrentRows,
      dispatch,
      editors,
      authoring,
      setSource,
      readSourcesView: sourceNavigation.readView,
      noteCellsChange,
      onRenewed: names => {
        if (mode === 'edit') {
          void runNotebook(undefined, 'edit', names);
        } else {
          presentation.noteRenewed(names);
        }
      },
      listRef,
      mode,
      changeMode: presentation.onModeChange
    },
    restore
  );

  const retryRuntime = async (): Promise<void> => {
    const {openings} = checkingRef.current;
    draft?.retry(frameKey + 1);
    const runtime = await restartRuntime();
    if (
      runtime !== undefined &&
      checkingRef.current.isOpen &&
      checkingRef.current.openings === openings &&
      runtimeRef.current === runtime
    ) {
      checkingRef.current.restoreRuntime = runtime;
      await runNotebook(undefined, 'press');
    }
  };

  const readReferences = (): string =>
    selectShape(store.getState(), notebookId)?.references ?? notebook.references;
  const citations: CitationSources = {
    list: () =>
      parseBibtex(readReferences()).entries.map(({record}) => ({key: record.key, title: record.title})),
    add: () => {
      const references = readReferences();
      const keys = new Set(parseBibtex(references).entries.map(({record}) => record.key));
      const key = computeNewSourceKey(keys);
      dispatch(referencesChanged(appendEmptySource(references, key)));
      noteCellsChange();
      return key;
    },
    listNoteIds: () => listDefinedNoteIds((readCurrentRows() ?? []).map(row => row.cell))
  };
  // The notebook says how to run a cell once, in the first cell with an output.
  const runHintRowId = rows.find(row => !isTextCell(row.cell) && !isDataCell(row.cell))?.id;
  const renderCell = (row: CellRow, cell: Cell, cellAuthoring: CellAuthoring): ReactNode => (
    <NotebookCell
      row={row}
      hints={{example: example(cell.name), runHint: row.id === runHintRowId ? 'shown' : 'hidden'}}
      mode={mode}
      sourceChanges={{
        onData: (source, settings) => {
          dispatch(dataCellChanged({id: row.id, source, settings}));
          handleSourceChange(cell.name, source);
          scheduleDataRun(checkingRef.current, row.id, readCurrentRows, names => {
            void runNotebook(undefined, 'edit', names);
          });
        },
        onShell: (part, text) => {
          dispatch(cellShellChanged({id: row.id, part, text}));
          noteCellEdit(cell.name);
        }
      }}
      onRevealProblem={problem => revealCell(cell.name, {from: problem.from, to: problem.to})}
      onRevealCellError={revealCellError}
      readSource={() => sourcesRef.current.get(cell.name) ?? cell.source}
      runs={runs}
      notebookAddresses={{sandboxOrigin, specifier}}
      runtimeKey={frameKey}
      links={{
        onSourceChange: source => {
          handleSourceChange(cell.name, source);
          if (isTextCell(cell)) {
            dispatch(cellSourceSet({id: row.id, source}));
          }
        },
        onRun: () => void runNotebook(cell.name, 'press'),
        onRunAndAdvance: async () => {
          const rows = readCurrentRows() ?? [];
          const index = rows.findIndex(candidate => candidate.id === row.id);
          if (index < 0) {
            return;
          }
          const next = rows[index + 1];
          if (next !== undefined) {
            void runNotebook(cell.name, 'press');
            authoringPage.focusCell(next.cell.name);
            return;
          }
          const refusal = await authoring().add(row.id, cell.language, '');
          if (refusal !== undefined) {
            void runNotebook(cell.name, 'press');
            announce(refusal);
            return;
          }
          const added = readCurrentRows()?.at(-1);
          if (added === undefined) {
            throw new Error('The added cell has no notebook row.');
          }
          // Admit the empty cell with this run so leaving it untouched never blocks publishing.
          void runNotebook(cell.name, 'press', [added.cell.name]);
        },
        languageService: readCellLanguageService(row, language.forCell),
        citations,
        onViewChange: view => {
          editors.attach(cell.name, view);
          attachEditHistories(pendingHistory.current, row.id, view);
        },
        onFocusRequested: () => editors.focusOnLoad(cell.name),
        subscribeToReveals: listener => editors.subscribeToReveals(cell.name, listener),
        onApplyFix: (_problem, fix) =>
          applyProblemFix(
            {
              ...languagePage,
              readCheckedSource: name => selectCell(store.getState(), name)?.checked?.source,
              addView: name => {
                const current = readCurrentRows()?.find(candidate => candidate.cell.name === name);
                if (current === undefined || current.cell.shell !== undefined) {
                  return;
                }
                dispatch(
                  cellFieldsChanged({
                    id: current.id,
                    cell: {...current.cell, shell: {html: '<div data-view></div>', css: ''}}
                  })
                );
                noteCellEdit(name);
              }
            },
            cell.name,
            fix
          )
      }}
      authoring={cellAuthoring}
      addedProblems={{
        prose: text.cells.get(row.id),
        query: queryProblems.get(cell.name),
        packages: packageProblems.get(cell.name),
        diagrams: diagramProblems.get(cell.name)
      }}
      text={{
        marks: text.marks,
        prepared: preparedText.templates.get(cell.name),
        onTemplateChange: template => publishText(row, template)
      }}
      runtimeActions={{
        onStop: () => {
          runs.update(current => askToStop(current, cell.name));
          runtimeRef.current?.stopCell(cell.name);
        },
        onControlChange: (controlId, value) => {
          checkingRef.current.hasReaderActivity = true;
          changeReaderControl(runtimeRef.current, runs, cell.name, controlId, value);
        },
        onQueryTable: queryTable,
        onRedrawChart: redrawChart,
        onInspectValue: inspectValue,
        onLoadFigure: carried.loadFigure,
        onPickRows: rowIds => {
          checkingRef.current.hasReaderActivity = true;
          return pickRows(runtimeRef.current, runs, cell.name, rowIds);
        },
        onMatchRows: match => {
          checkingRef.current.hasReaderActivity = true;
          return matchRows(runtimeRef.current, runs, cell.name, match);
        }
      }}
    />
  );

  const {article} = presentation;
  const readerRuntime: ReaderRuntime = {
    runs,
    sandboxOrigin,
    runtimeKey: frameKey,
    runId: readerRunId,
    onReachCell: cellName => {
      const current = runtimeRef.current;
      const owner = checkingRef.current;
      if (current !== undefined && owner.admittedRuntime === current && owner.admittedNames.has(cellName)) {
        current.startCells([cellName]);
      }
    },
    onRunCell: cellName => void runNotebook(cellName, 'press'),
    onStopCell,
    onControlChange: (cellName, controlId, value) => {
      checkingRef.current.hasReaderActivity = true;
      onControlChange(cellName, controlId, value);
    },
    onQueryTable: queryTable,
    onRedrawChart: redrawChart,
    onInspectValue: inspectValue,
    onPickRows: (cellName, rowIds) => {
      checkingRef.current.hasReaderActivity = true;
      return onPickRows(cellName, rowIds);
    },
    onMatchRows: (cellName, match) => {
      checkingRef.current.hasReaderActivity = true;
      return onMatchRows(cellName, match);
    },
    onRetry: () => void retryRuntime()
  };
  const preloadDraftEngine = (language: Parameters<RuntimeHost['preloadEngine']>[0]): void => {
    const current = runtimeRef.current;
    const owner = checkingRef.current;
    if (owner.isOpen && current !== undefined && owner.admittedRuntime === current) {
      current.preloadEngine(language);
    }
  };
  const cellContent = (
    <NotebookContent
      handoff={handoff}
      runs={runs}
      editor={{rows, preview, listRef, authoring, renderCell}}
      reader={{
        runtime: readerRuntime,
        listRef,
        enginePrestart: {imports: article?.imports, onPreload: preloadDraftEngine}
      }}
    />
  );
  const sourcesEditor = (
    <NotebookSourcesEditor
      mode={handoff.shownMode}
      source={references}
      readSource={readReferences}
      problems={text.referenceProblems}
      checkedSource={references}
      onViewChange={sourceNavigation.onViewChange}
      onFocusRequested={editors.cancelPendingFocus}
      onSourceChange={source => {
        dispatch(referencesChanged(source));
        noteCellsChange();
      }}
      onRun={() => {
        checkNow();
      }}
    />
  );

  const frame: PageFrameProps = {
    title: hero.title,
    heading: (
      <NotebookHeading
        mode={handoff.shownMode}
        hero={hero}
        changeHero={changeHero}
        notices={notices}
        titleRef={titleRef}
      />
    ),
    actions: pageActions.actions,
    modes: {
      mode,
      layout: handoff.shownMode,
      onModeChange: presentation.onModeChange,
      isDisabled: presentation.isPreparing
    },
    children: (
      <div className={notebookColumn} data-draft-cells {...TYPING_REGION}>
        <NotebookCheckLine
          mode={handoff.shownMode}
          runs={runs}
          rows={rows}
          added={{text, queryProblems, packageProblems, diagramProblems}}
          onRetry={() => void retryRuntime()}
          onCheckAgain={() => void checkNow()}
        />
        {renderPreviewNotice(presentation)}
        {cellContent}
        {sourcesEditor}
        <EditorKeyboardHint />
        <RuntimeFrame key={frameKey} ref={frameRef} />
        {pageActions.dialog}
      </div>
    )
  };
  const notePreviewActivity = (event: {target: EventTarget}): void =>
    notePreviewGesture(event, mode, listRef.current, checkingRef);
  return (
    <div
      onClickCapture={readCitationClick(mode, sourceNavigation.onCitationClick)}
      onPointerDownCapture={notePreviewActivity}
      onKeyDownCapture={notePreviewActivity}
    >
      <NotebookFrame
        frame={frame}
        renderFrame={renderFrame}
        runs={runs}
        draft={draft}
        frameKey={frameKey}
        notebookId={notebookId}
        readNotebook={readNotebook}
        runAll={() => runNotebook(undefined, 'press')}
        focusTitle={focusTitle}
        applySaved={(saved, by) => presentation.followSaved(() => applySaved(saved, by))}
        readRestore={readRestore}
        diagrams={diagramGate}
      />
    </div>
  );
}

function NotebookContent({
  handoff: {versions, isChanging, destination},
  runs,
  editor,
  reader
}: {
  readonly handoff: PresentationHandoff;
  readonly runs: RunStore;
  readonly editor: ComponentProps<typeof CellList>;
  readonly reader: Omit<ComponentProps<typeof NotebookArticle>, 'cells' | 'text' | 'problems'>;
}) {
  return (
    <div className={contentStage} aria-busy={isChanging || undefined}>
      {versions.map((snapshot, index) => {
        const isDestination = !isChanging || index === versions.length - 1;
        const isPreparing = isChanging && isDestination;
        return (
          <NotebookPresentation
            key={snapshot === undefined ? 'edit' : 'read'}
            article={snapshot}
            runs={runs}
            editor={editor}
            reader={reader}
            isDestination={isDestination}
            isPreparing={isPreparing}
            destination={isDestination ? destination : undefined}
          />
        );
      })}
    </div>
  );
}

function NotebookPresentation({
  article,
  runs,
  editor,
  reader,
  isDestination,
  isPreparing,
  destination
}: Omit<ComponentProps<typeof NotebookContent>, 'handoff'> & {
  readonly article: ArticleSnapshot | undefined;
  readonly isDestination: boolean;
  readonly isPreparing: boolean;
  readonly destination: RefObject<HTMLDivElement | null> | undefined;
}) {
  return (
    <div
      ref={destination}
      className={contentSurface({phase: isPreparing ? 'preparing' : 'shown'})}
      aria-hidden={isPreparing || undefined}
      inert={isPreparing || undefined}
      data-presentation-preparing={isPreparing || undefined}
    >
      <DrawingDestinationProvider isActive={isDestination}>
        {article === undefined ? (
          <RuntimeLoadProvider runs={runs}>
            <CellList {...editor} listRef={isDestination ? editor.listRef : null} />
          </RuntimeLoadProvider>
        ) : (
          <NotebookArticle
            cells={article.cells}
            text={article.text}
            problems={article.problems}
            {...reader}
            listRef={isDestination ? reader.listRef : null}
          />
        )}
      </DrawingDestinationProvider>
    </div>
  );
}

function NotebookFrame(props: NotebookFrameProps & {readonly draft: DraftObserver}) {
  const {draft} = props;
  return (
    <DraftFrame
      frame={props.frame}
      renderFrame={props.renderFrame}
      runs={props.runs}
      observation={draft.observation}
      frameKey={props.frameKey}
      notebookId={props.notebookId}
      readNotebook={props.readNotebook}
      runAll={props.runAll}
      focusTitle={props.focusTitle}
      applySaved={props.applySaved}
      readRestore={props.readRestore}
      diagrams={props.diagrams}
    />
  );
}

function DraftFrame({
  frame,
  renderFrame,
  runs,
  observation,
  frameKey,
  notebookId,
  readNotebook,
  runAll,
  focusTitle,
  applySaved,
  readRestore,
  diagrams
}: NotebookFrameProps & {readonly observation: DraftObservation}) {
  const run = useRunValue(runs, current => current);
  const readiness = deriveDraftReadiness(observation, run, frameKey, diagrams);
  return renderFrame(frame, {
    notebookId,
    readNotebook,
    runAll,
    focusTitle,
    applySaved,
    readRestore,
    ...readiness
  });
}

function NotebookSourcesEditor({
  mode,
  ...props
}: ComponentProps<typeof SourcesEditor> & {readonly mode: NotebookMode}) {
  if (mode !== 'edit') {
    return undefined;
  }
  return <SourcesEditor {...props} />;
}

function NotebookCheckLine({
  mode,
  ...props
}: ComponentProps<typeof CheckLine> & {readonly mode: NotebookMode}) {
  if (mode !== 'edit') {
    return undefined;
  }
  return (
    <div className={statusRow} data-check-status-row>
      <CheckLine {...props} />
    </div>
  );
}

/** The notebook's one line about itself: an error thrown outside any cell, or the check's answer. */
function CheckLine({
  runs,
  rows,
  added,
  onRetry,
  onCheckAgain
}: {
  runs: RunStore;
  rows: readonly CellRow[];
  added: ShownAdditions;
  onRetry: () => void;
  onCheckAgain: () => void;
}) {
  const check = useEditorSelector(selectCheckWithPackageVersions);
  const runNotice = useEditorSelector(selectRunNotice);
  const uncaught = useRunValue(runs, run => run.uncaught);
  const runCells = useRunValue(runs, run => run.cells);
  const hasFailed = [...runCells.values()].some(cell => cell.status === 'failed');
  const cells = useEditorSelector(state => state.cells.entities);
  const load = useRunValue(runs, run => run.load);
  const line = computeCheckLine(
    check,
    uncaught ?? runNotice,
    readShownErrors(rows, cells, added, runCells),
    load
  );
  return (
    <>
      <p
        className={checkLine({tone: line.tone})}
        role="status"
        aria-live={runNotice === undefined ? undefined : 'off'}
      >
        {/* The outcome keeps its text while a wait shows in its place, so a wait never re-announces it. */}
        <span className={line.wait === undefined ? undefined : heardOnly}>{line.heard}</span>
        {line.wait !== undefined && <span aria-hidden>{line.wait}</span>}
      </p>
      {check.kind === 'unanswered' && (
        <Button size="sm" onPress={onCheckAgain}>
          Check again
        </Button>
      )}
      {(hasFailed || load === 'unreachable') && (
        <Button size="sm" onPress={onRetry}>
          Try again
        </Button>
      )}
    </>
  );
}

/**
 * A cell with its chrome from the store. Before the store knows the cell, as in a server render, it
 * draws as unchecked and unrun.
 */
function NotebookCell({
  row,
  hints: {example, runHint},
  mode,
  readSource,
  sourceChanges,
  onRevealProblem,
  onRevealCellError,
  runs,
  notebookAddresses: {sandboxOrigin, specifier},
  runtimeKey,
  links,
  authoring,
  addedProblems,
  text,
  runtimeActions
}: NotebookCellProps) {
  const cellName = row.cell.name;
  const [dataActions, setDataActions] = useState<DataGridActions | undefined>(undefined);
  const {cell, checked, onTypingLineChange} = useCellCheck(cellName, runs);
  const {run, turn, fileWait} = useCellRunWithFileWait(runs, cellName);
  const figure = readFigure(run.display);
  const copiedSizing = readPendingCopiedSizing(sandboxOrigin, row.cell, run);
  const problems = computeNotebookCellProblems(checked, [
    addedProblems.prose,
    addedProblems.query,
    addedProblems.packages,
    addedProblems.diagrams
  ]);
  const notebookExports = useNotebookExports(row.cell, cell, specifier);
  const renderSource = (sourceLinks: CellEditorLinks): ReactNode =>
    computeCellSource(
      row.cell,
      computeUnderlinedCheck(contextualizeCheckedCell(cell.checked, runs.read().cells), [
        addedProblems.query,
        addedProblems.packages,
        addedProblems.diagrams
      ]),
      readSource,
      {...sourceLinks, onTypingLineChange},
      sourceChanges,
      setDataActions,
      example
    );
  return (
    <CellView
      cell={row.cell}
      renderSource={renderSource}
      problems={problems}
      dataActions={dataActions}
      onRevealProblem={onRevealProblem}
      onRevealCellError={onRevealCellError}
      run={run}
      turn={turn}
      runBlock={cell.runBlock}
      changeMark={cell.changeMark}
      fileWait={fileWait}
      edits={readCellEdits(cell.isEditedSinceRun)}
      notebookExports={notebookExports}
      links={links}
      authoring={authoring}
      marks={text.marks}
      prepared={text.prepared}
      anchorPrefix={row.id}
      onTemplateChange={text.onTemplateChange}
      onStop={runtimeActions.onStop}
      onControlChange={runtimeActions.onControlChange}
      onInspectValue={runtimeActions.onInspectValue}
      runHint={runHint}
      view={computeViewFrame(row.cell, run, sandboxOrigin, runtimeKey, 'run-hint', copiedSizing)}
      figure={computeFigure(row.cell, run, sandboxOrigin, figure, runtimeActions, copiedSizing)}
      packageCost={readShownPackageCost(mode, row.cell.source, run.packageCost)}
    />
  );
}

/**
 * The stored check stays authoritative for runs while its active-line presentation can wait.
 * @sideEffect Tracks the line being typed.
 */
function useCellCheck(cellName: string, runs: RunStore) {
  const cell = useEditorSelector(state => selectCell(state, cellName)) ?? UNCHECKED_CELL;
  const [typingLine, onTypingLineChange] = useState<number | undefined>(undefined);
  const checked = useProblemRunContext(computeTypingCheck(cell.checked, typingLine), runs);
  return {cell, checked, onTypingLineChange};
}

/** Keeps completed-line and semantic errors visible while a Python statement is being written. */
function computeTypingCheck(checked: CheckedCell | undefined, typingLine: number | undefined) {
  if (checked === undefined || typingLine === undefined) {
    return checked;
  }
  return {
    ...checked,
    problems: checked.problems.filter(
      problem => problem.isSyntaxError !== true || problem.line !== typingLine
    )
  };
}

function readCellEdits(isEditedSinceRun: boolean): 'edited' | 'unedited' {
  return isEditedSinceRun ? 'edited' : 'unedited';
}

/** The error-level problems the notebook's cells show, whichever check found them. */
function readShownErrors(
  rows: readonly CellRow[],
  cells: Readonly<Record<string, CellEntry | undefined>>,
  added: ShownAdditions,
  runCells: NotebookRun['cells']
): readonly CellProblem[] {
  return rows.flatMap(row =>
    computeNotebookCellProblems(contextualizeCheckedCell(cells[row.cell.name]?.checked, runCells), [
      added.text?.cells.get(row.id),
      added.queryProblems.get(row.cell.name),
      added.packageProblems.get(row.cell.name),
      added.diagramProblems.get(row.cell.name)
    ]).filter(problem => problem.severity === 'error')
  );
}

/** A cell subscribes to its diagnostic context, not to every unrelated runtime update. */
function useProblemRunContext(checked: CheckedCell | undefined, runs: RunStore): CheckedCell | undefined {
  const read = useMemo(() => createProblemContextReader(checked), [checked]);
  return useRunValue(runs, read);
}

function createProblemContextReader(checked: CheckedCell | undefined) {
  const cache = {value: checked};
  return (run: NotebookRun): CheckedCell | undefined => {
    const next = contextualizeCheckedCell(checked, run.cells);
    if (next?.problems.every((problem, index) => problem.message === cache.value?.problems[index]?.message)) {
      return cache.value;
    }
    cache.value = next;
    return next;
  };
}

function contextualizeCheckedCell(
  checked: CheckedCell | undefined,
  runCells: NotebookRun['cells']
): CheckedCell | undefined {
  if (checked === undefined || !checked.problems.some(problem => problem.unknownCell !== undefined)) {
    return checked;
  }
  return {...checked, problems: [...contextualizeCellProblems(checked.problems, runCells)]};
}

/** The compiler's problems, then each added one's, while it read the source the compiler checked. */
function computeNotebookCellProblems(
  checked: CheckedCell | undefined,
  addedProblems: readonly (TextCellProblems | undefined)[]
): readonly CellProblem[] {
  return addedProblems
    .filter(added => added !== undefined && added.source === checked?.source)
    .reduce<readonly CellProblem[]>(
      (problems, added) => mergeCellProblems(problems, added?.problems ?? NO_PROBLEMS),
      checked?.problems ?? NO_PROBLEMS
    );
}

/*
 * Styles.
 */

const notebookHeading = css({display: 'flex', flexDirection: 'column', gap: 'notebook'});

/** The hero's typing region, which leaves the heading's layout to the hero itself. */
const heroRegion = css({display: 'contents'});

/** The column a cell lays itself out by: its width, not the window's, since a sidebar takes some. */
const notebookColumn = css({
  containerName: 'article',
  containerType: 'inline-size',
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook'
});

/** The previous presentation stays real while the next one's frames find their final dimensions. */
const contentStage = css({position: 'relative', minWidth: 'none'});

const contentSurface = cva({
  base: {display: 'flex', flexDirection: 'column', gap: 'notebook', minWidth: 'none'},
  variants: {
    phase: {
      shown: {},
      // Hidden frames suspend animation callbacks that canvas drawings need before the handoff.
      preparing: {
        position: 'absolute',
        insetInline: 'none',
        insetBlockStart: 'none',
        opacity: 'hidden',
        pointerEvents: 'none'
      }
    }
  }
});

const statusRow = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'cell.gap',
  ...CHECK_STATUS_ROW_SIZE
});

const stalePreview = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'cell.gap',
  paddingInline: 'cell.inline',
  fontSize: 'note',
  color: 'text.muted'
});

/** Only a changed outcome is announced, while the visible sentence keeps one stable starting point. */
const heardOnly = css({srOnly: true});

const checkLine = cva({
  base: {
    flex: '1 1 0',
    minWidth: 'none',
    minHeight: 'statusLine',
    fontSize: 'note',
    color: 'text.muted',
    // The check's timing changes with each check, so its digits keep one width.
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere'
  },
  variants: {tone: {muted: {color: 'text.muted'}, ok: {color: 'success'}, error: {color: 'danger'}}}
});

/*
 * Hooks.
 */

/** @sideEffect Gives a cell name's resting button the same linked history as its source. */
function useCellHeadingHistory(
  list: RefObject<HTMLElement | null>,
  readRows: () => readonly CellRow[] | undefined,
  histories: RefObject<Map<string, readonly EditHistoryGroup[]>>
): void {
  const replay = (direction: 'undo' | 'redo', event: KeyboardEvent): void => {
    if (event.isComposing || event.repeat || checkIsPageCovered()) {
      return;
    }
    const name = readHeadingCellName(list.current, event);
    const row = readRows()?.find(candidate => candidate.cell.name === name);
    if (row === undefined) {
      return;
    }
    const groups = histories.current.get(row.id) ?? [];
    const group =
      direction === 'undo'
        ? groups.findLast(candidate => candidate.readStatus() === 'applied')
        : groups.find(candidate => candidate.readStatus() === 'undone');
    if (group === undefined) {
      return;
    }
    event.preventDefault();
    if (!group.replay(direction)) {
      announce('Undo newer edits in the other renamed cells first.');
    }
  };
  const options = {preventDefault: false, ignoreDefaultPrevented: true, platform: readKeyboardPlatform()};
  useHotkey('Mod+Z', event => replay('undo', event), options);
  useHotkey('Mod+Shift+Z', event => replay('redo', event), options);
  useHotkey('Mod+Y', event => replay('redo', event), options);
}

/** @sideEffect Owns the mounted notebook's admission and focus listeners. */
function useNotebookLifetime(
  checkingRef: RefObject<NotebookChecking>,
  editors: EditorRegistry,
  dispatch: ReturnType<typeof useEditorStore>['dispatch'],
  onOpen: () => void,
  recovery: {readonly key: number; readonly run: () => void},
  history: {
    readonly list: RefObject<HTMLElement | null>;
    readonly readRows: () => readonly CellRow[] | undefined;
  }
) {
  const pendingHistory = useRef(new Map<string, readonly EditHistoryGroup[]>());
  const headingHistory = useRef(new Map<string, readonly EditHistoryGroup[]>());
  useCellHeadingHistory(history.list, history.readRows, headingHistory);
  const openNotebook = useEffectEvent(onOpen);
  useEffect(() => {
    const checking = checkingRef.current;
    // React may close and reopen an effect, so each setup owns a fresh admission.
    checking.isOpen = true;
    checking.openings += 1;
    window.addEventListener('pointerdown', editors.cancelPendingFocus, FOCUS_GESTURE_CAPTURE);
    window.addEventListener('keydown', editors.cancelPendingFocus, FOCUS_GESTURE_CAPTURE);
    openNotebook();
    return () => {
      window.removeEventListener('pointerdown', editors.cancelPendingFocus, FOCUS_GESTURE_CAPTURE);
      window.removeEventListener('keydown', editors.cancelPendingFocus, FOCUS_GESTURE_CAPTURE);
      editors.cancelPendingFocus();
      checking.isOpen = false;
      checking.restoringCells.clear();
      checking.admittedRuntime = undefined;
      checking.admittedNames = NO_ADMITTED_NAMES;
      checking.admittedCells = NO_ADMITTED_CELLS;
      checking.restoreRuntime = undefined;
      checking.latest = undefined;
      checking.running = undefined;
      window.clearTimeout(checking.timer);
      window.clearTimeout(checking.dataRunTimer);
      checking.editedDataCellIds.clear();
      checking.heldDataTargets.clear();
      dispatch(notebookClosed());
    };
  }, [checkingRef, dispatch, editors]);
  useRuntimeRecovery(recovery.key, recovery.run);
  return {pendingHistory, headingHistory};
}

/** @sideEffect Starts recovery work only after a lost frame has been replaced. */
function useRuntimeRecovery(recoveryKey: number, recover: () => void): void {
  const recoverFrame = useEffectEvent(recover);
  useEffect(() => {
    if (recoveryKey > 0) {
      recoverFrame();
    }
  }, [recoveryKey]);
}

/** @sideEffect Reveals Edit and focuses its mounted title when requested. */
function useTitleFocus(
  {mode, shownMode}: {readonly mode: NotebookMode; readonly shownMode: NotebookMode},
  changeMode: (mode: NotebookMode) => void,
  opening: RefObject<NotebookChecking>
) {
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const isFocusPending = useRef(false);
  const presentation = useRef({mode, changeMode});
  useLayoutEffect(() => {
    presentation.current.mode = mode;
    presentation.current.changeMode = changeMode;
  }, [mode, changeMode]);
  // The title's field mounts once the editor is shown, which can be frames after Edit is chosen.
  useLayoutEffect(() => {
    if (shownMode === 'edit' && isFocusPending.current) {
      isFocusPending.current = false;
      focusMountedTitle(titleRef.current);
    }
  }, [shownMode]);
  const focusTitle = (): void => {
    if (!opening.current.isOpen) {
      throw new Error('This notebook is no longer open.');
    }
    if (presentation.current.mode === 'edit' && titleRef.current !== null) {
      focusMountedTitle(titleRef.current);
      return;
    }
    isFocusPending.current = true;
    if (presentation.current.mode !== 'edit') {
      presentation.current.changeMode('edit');
    }
  };
  return {titleRef, focusTitle};
}

/**
 * Keeps the shown presentation until the next one's frames have their final size, so everything placed
 * by mode, from the heading to the check line, swaps in the same frame as the cells.
 */
function usePresentationHandoff(article: ArticleSnapshot | undefined, runs: RunStore): PresentationHandoff {
  const [shown, setShown] = useState(article);
  const destination = useRef<HTMLDivElement>(null);
  const isChanging = (shown === undefined) !== (article === undefined);
  if (!isChanging && shown !== article) {
    setShown(article);
  }
  useLayoutEffect(() => {
    if (!isChanging) {
      return undefined;
    }
    const root = destination.current;
    if (root === null) {
      throw new Error('The next notebook presentation is not mounted.');
    }
    return watchDrawingDestination(root, runs, () => setShown(article));
  }, [article, shown, isChanging, runs]);
  return {
    versions: isChanging ? [shown, article] : [article],
    isChanging,
    destination,
    shownMode: shown === undefined ? 'edit' : 'read'
  };
}

function useDraftObservation(): DraftObserver {
  const [observation, setObservation] = useState<DraftObservation>(INITIAL_DRAFT_OBSERVATION);
  return {
    observation,
    edit: revision => setObservation(current => ({...current, revision})),
    settle: async (checked, outcome, summary, runtime) => {
      const plan = await readFullRunPlan(checked, outcome);
      const settled = {
        revision: checked.editCount,
        check: computeCheckReadiness(outcome, summary),
        names: plan.kind === 'run' ? plan.executed : [],
        emptyCells: listEmptyCodeCells(checked.notebook.cells),
        signatureByCell: plan.kind === 'run' ? plan.signatureByCell : undefined,
        blockedReason: computeBlockedReason(plan, runtime, 'names')
      };
      setObservation(current => (current.revision === checked.editCount ? {...current, settled} : current));
    },
    admit: admission =>
      setObservation(current => ({
        ...current,
        admission: {...admission, frameKey: current.frameKey}
      })),
    prepare: (pending, checkIsCurrent) => {
      setObservation(current => ({...current, preparing: true}));
      const finish = (): void => {
        if (checkIsCurrent()) {
          setObservation(current => ({...current, preparing: false}));
        }
      };
      void pending.then(finish, finish);
    },
    retry: frameKey => setObservation(current => ({...current, frameKey}))
  };
}

function useNotebookActions(
  readNotebook: () => Notebook,
  onRunAll: () => void,
  runs: RunStore,
  mode: NotebookMode
): {readonly actions: readonly PageAction[]; readonly dialog: ReactNode} {
  const download = useNotebookDownload(readNotebook);
  const runAllAction = useRunAllAction(onRunAll, runs, mode);
  return {
    actions: mode === 'edit' ? [download.action, runAllAction] : [download.action],
    dialog: download.dialog
  };
}

/** Citation navigation belongs to the mounted sources editor, not to individual prose cells. */
function useSourceNavigation(source: string, text: NotebookText | undefined, editors: EditorRegistry) {
  const state = useRef<SourceNavigation>({
    editors,
    source,
    text: undefined,
    view: undefined,
    pendingKey: undefined,
    isCurrent: false
  });
  useLayoutEffect(() => {
    const navigation = state.current;
    navigation.isCurrent = true;
    return () => {
      navigation.isCurrent = false;
      navigation.editors.consumeFocus(SOURCE_FOCUS_OWNER);
      navigation.text = undefined;
      navigation.view = undefined;
      navigation.pendingKey = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    const navigation = state.current;
    navigation.source = source;
    navigation.text = text;
    revealPendingSource(navigation);
  }, [source, text]);
  return {
    onCitationClick: (event: MouseEvent<HTMLDivElement>): void => {
      if (!checkCanFollowTextAnchor(event) || !(event.target instanceof Element)) {
        return;
      }
      const link = event.target.closest<HTMLAnchorElement>('a.citation[data-citation-key][data-text-target]');
      if (link === null || !event.currentTarget.contains(link)) {
        return;
      }
      event.preventDefault();
      const navigation = state.current;
      if (!navigation.isCurrent) {
        return;
      }
      navigation.pendingKey = link.getAttribute('data-citation-key') ?? undefined;
      navigation.editors.claimFocus(SOURCE_FOCUS_OWNER);
      revealPendingSource(navigation);
    },
    onViewChange: (view: CellEditorView | undefined): void => {
      const navigation = state.current;
      if (!navigation.isCurrent) {
        return;
      }
      navigation.view = view;
      if (view === undefined) {
        navigation.pendingKey = undefined;
        navigation.editors.consumeFocus(SOURCE_FOCUS_OWNER);
        return;
      }
      revealPendingSource(navigation);
    },
    readView: (): CellEditorView | undefined => state.current.view
  };
}

/**
 * The authored notebook model and source navigation. Before the store opens this notebook, its
 * metadata and rows come from the opening document.
 * @sideEffect Keeps the rendered heading for a reload.
 */
function useNotebookDocument(
  {notebookId, store: notebookStore}: DraftIdentity,
  notebook: Notebook,
  editors: EditorRegistry,
  runtime: RefObject<RuntimeHost | undefined>,
  mode: NotebookMode,
  openingText: NotebookText
): {
  readonly hero: {readonly title: string; readonly summary: string};
  readonly openingId: string;
  readonly preview: string | undefined;
  readonly rows: readonly CellRow[];
  readonly text: NotebookText;
  readonly queryProblems: ReadonlyMap<string, SqlQueryProblems>;
  readonly packageProblems: ReadonlyMap<string, TextCellProblems>;
  readonly diagramProblems: ReadonlyMap<string, TextCellProblems>;
  readonly diagramGate: DiagramGate;
  readonly references: string;
  readonly sourceNavigation: ReturnType<typeof useSourceNavigation>;
} {
  const textPrefix = useId();
  const shape = useEditorSelector(state => {
    const stored = selectShape(state, notebookId);
    return stored?.openingId === textPrefix ? stored : undefined;
  });
  const storedRows = useEditorSelector(state => (shape === undefined ? undefined : selectRows(state)));
  const [selectText] = useState(createSelectNotebookText);
  const text = useEditorSelector(state => {
    if (shape === undefined) {
      return openingText;
    }
    return selectText(state, notebookId, textPrefix) ?? openingText;
  });
  const document = shape ?? notebook;
  useDraftHeadingSnapshot(notebookStore, notebookId, document);
  const references = document.references;
  const sourceNavigation = useSourceNavigation(references, text, editors);
  const rows = storedRows ?? computeOpeningRows(notebook);
  const queryProblems = useSqlQueryProblems(rows, runtime, mode);
  const packageProblems = useRPackageProblems(rows, runtime, mode);
  const {problems: diagramProblems, gate: diagramGate} = useDiagramProblems(rows);
  return {
    hero: document,
    openingId: textPrefix,
    preview: document.preview,
    rows,
    text,
    queryProblems,
    packageProblems,
    diagramProblems,
    diagramGate,
    references,
    sourceNavigation
  };
}

/**
 * Preview captures one draft and keeps its runtime. Late preparation belongs to the opening that asked
 * for it, never a replacement notebook or newer edit.
 * @sideEffect Prepares prose, changes presentation and remounts view frames.
 */
function useNotebookPresentation(page: PresentationPage): {
  readonly article: ReturnType<typeof readPreparedArticle> | undefined;
  readonly handoff: PresentationHandoff;
  readonly isPreparing: boolean;
  readonly problem: string | undefined;
  readonly isStale: boolean;
  readonly onModeChange: (mode: NotebookMode) => void;
  readonly onUpdate: () => void;
  readonly noteEdit: () => void;
  readonly noteRenewed: (names: readonly string[]) => void;
  readonly followSaved: (apply: () => 'applied' | 'rebuild') => 'applied' | 'rebuild';
} {
  const {checking, runtime, mode, setMode, onAdmissionChange} = page;
  const idPrefix = useId();
  const [snapshot, setSnapshot] = useState<ArticleSnapshot>();
  const [isPreparing, setIsPreparing] = useState(false);
  const [problem, setProblem] = useState<string>();
  // Whether the editor holds edits the open preview was made before, as a newer version installs.
  const [isStale, setIsStale] = useState(false);
  // Several edits of one install, or of one stale turn, announce the line once.
  const isStaleAnnounced = useRef(false);

  const follow = useRef({isBusy: false, shouldFollow: false, isInstalling: false, shouldWaitForPress: false});

  const renewed = useRef(new Set<string>());
  const stopScrollHold = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopScrollHold.current?.(), []);
  const noteEdit = (): void => {
    if (mode !== 'read' || follow.current.isInstalling || isStaleAnnounced.current) {
      return;
    }
    isStaleAnnounced.current = true;
    setIsStale(true);
    announce(STALE_PREVIEW);
  };
  const hearSavedChange = useEffectEvent((change: NotebookChange | undefined): void => {
    if (change === undefined || change.notebookId !== page.notebookId) {
      return;
    }
    if (!('isMissed' in change) && change.by === undefined) {
      return;
    }
    if (mode === 'read' && !checkIsIdlePreview(page)) {
      follow.current.shouldWaitForPress = true;
    }
  });
  useEffect(() => page.notebookStore.subscribe(hearSavedChange), [page.notebookStore]);

  useEffect(() => {
    const host = runtime.current;
    const owner = checking.current;
    if (host === undefined || owner.admittedRuntime !== host) {
      return;
    }
    const names: string[] = [];
    for (const cell of owner.admittedCells) {
      if ('viewShell' in cell && cell.viewShell !== undefined) {
        names.push(cell.name);
      }
    }
    if (names.length > 0) {
      host.remountViews(names);
    }
  }, [mode, runtime, checking]);

  const markCurrent = (): void => {
    renewed.current.clear();
    isStaleAnnounced.current = false;
    setIsStale(false);
  };
  const followPreview = async (): Promise<void> => {
    const owner = checking.current;
    if (follow.current.isBusy || !owner.isOpen) {
      return;
    }
    follow.current.isBusy = true;
    follow.current.shouldFollow = false;
    const {openings} = owner;
    try {
      const didRefresh = await enterPreview(
        page,
        idPrefix,
        setSnapshot,
        'follow',
        Array.from(renewed.current),
        () => checkIsPreviewUndisturbed(page)
      );
      if (didRefresh) {
        markCurrent();
      } else {
        noteEdit();
      }
    } catch {
      if (checkIsOpeningCurrent(owner, openings)) {
        noteEdit();
      }
    } finally {
      follow.current.isBusy = false;
      if (follow.current.shouldFollow && checkIsIdlePreview(page)) {
        void followPreview();
      }
    }
  };
  /** Prepares Preview of the notebook as the editor holds it, as entering Preview does. */
  const preview = async (): Promise<void> => {
    const owner = checking.current;
    if (follow.current.isBusy || !owner.isOpen) {
      return;
    }
    follow.current.isBusy = true;
    blurAuthorInput();
    setIsPreparing(true);
    const {openings} = owner;
    follow.current.shouldFollow = false;
    setProblem(undefined);
    try {
      await enterPreview(page, idPrefix, setSnapshot, 'press', [], () => true);
      markCurrent();
      follow.current.shouldWaitForPress = false;
    } catch (error) {
      if (checkIsOpeningCurrent(owner, openings)) {
        onAdmissionChange('edit');
        setProblem(error instanceof Error ? error.message : String(error));
      }
    } finally {
      follow.current.isBusy = false;
      if (checkIsOpeningCurrent(owner, openings)) {
        setIsPreparing(false);
      }
      if (follow.current.shouldFollow && checkIsIdlePreview(page)) {
        void followPreview();
      }
    }
  };
  const changeMode = async (next: NotebookMode): Promise<void> => {
    if (next === mode || isPreparing || !checking.current.isOpen) {
      return;
    }
    if (next === 'read') {
      await preview();
      return;
    }
    blurAuthorInput();
    page.retireSavedCells();
    onAdmissionChange('edit');
    setMode('edit');
    setProblem(undefined);
    isStaleAnnounced.current = false;
    setIsStale(false);
  };
  const article = readModeArticle(mode, snapshot);
  const handoff = usePresentationHandoff(article, page.runs);
  return {
    article,
    handoff,
    isPreparing,
    problem,
    isStale: mode === 'read' && isStale,
    onModeChange: next => void changeMode(next),
    onUpdate: () => void preview(),
    noteEdit,
    noteRenewed: names => {
      for (const name of names) {
        renewed.current.add(name);
      }
    },
    followSaved: apply => {
      const canFollow =
        mode === 'read' &&
        !isStaleAnnounced.current &&
        !follow.current.shouldWaitForPress &&
        (follow.current.isBusy ? checkIsPreviewUndisturbed(page) : checkIsIdlePreview(page));
      const scrollY = window.scrollY;
      follow.current.isInstalling = true;
      try {
        const result = apply();
        if (result === 'applied' && mode === 'read') {
          if (canFollow) {
            stopScrollHold.current?.();
            stopScrollHold.current = holdScroll(scrollY, page.listRef.current, () => {
              stopScrollHold.current = undefined;
            });
            follow.current.shouldFollow = true;
            void followPreview();
          } else {
            follow.current.isInstalling = false;
            noteEdit();
          }
        }
        return result;
      } finally {
        follow.current.isInstalling = false;
      }
    }
  };
}

/**
 * The editor's host, checker and store, the source, check and editor owners for this notebook opening,
 * and whether this page just started the notebook.
 * @sideEffect Retains the owners for this notebook opening.
 */
function useNotebookOpening(
  notebook: Notebook,
  templates: ReadonlyMap<string, PreparedTextTemplate>,
  {notebookStore, notebookId}: {readonly notebookStore: NotebookStore; readonly notebookId: string}
) {
  const {host, checker} = useEditor();
  const isFresh = useIsFreshNotebook(notebookStore, notebookId);
  const store = useEditorStore();
  const [exampleCell, setExampleCell] = useState(
    isFresh && notebook.cells.length === 1 && notebook.cells[0]?.source === ''
      ? notebook.cells[0].name
      : undefined
  );
  useEffect(
    () =>
      store.startListening({
        matcher: isAnyOf(cellAdded, cellEdited, cellSourceInstalled),
        effect: () => setExampleCell(undefined)
      }),
    [store]
  );
  const [editors] = useState(createEditorRegistry);
  const [mode, setMode] = useState<NotebookMode>('edit');
  const [readerRunId, setReaderRunId] = useState<number>();
  const [openingTemplates] = useState(() => new Map(templates));
  const templatesRef = useRef(openingTemplates);
  const sourcesRef = useRef(readSources(notebook));
  const checkingRef = useRef<NotebookChecking>({
    hasReaderActivity: false,
    retiredPreviewCells: new Set(),
    latest: undefined,
    sharedNames: new Map(),
    timer: undefined,
    dataRunTimer: undefined,
    editedDataCellIds: new Set(),
    heldDataTargets: new Set(),
    editCount: 0,
    lastEditByCell: new Map(),
    isOpen: true,
    openings: 0,
    running: undefined,
    restoringCells: new Set(),
    rekeyedCells: new Set(),
    renameUnedited: new Set(),
    restoreRuntime: undefined,
    presentation: 'edit',
    admittedRuntime: undefined,
    admittedNames: NO_ADMITTED_NAMES,
    admittedCells: NO_ADMITTED_CELLS,
    lastRunEditCount: undefined,
    recordedRows: new WeakMap()
  });
  // Each editor keeps this service while later renders attach the page's current callbacks.
  const [language] = useState(() => createNotebookLanguage(checker, host.searchImportableNodes));
  return {
    host,
    checker,
    store,
    editors,
    mode,
    setMode,
    readerRunId,
    setReaderRunId,
    templatesRef,
    sourcesRef,
    checkingRef,
    language,
    isFresh,
    example: (name: string) => (name === exampleCell ? () => setExampleCell(undefined) : undefined)
  };
}

/*
 * Helpers.
 */

/**
 * Gives each carried result the admitted program's imports, against the sources it was carried with.
 * @sideEffect Updates `runs`.
 */
function adoptCarriedRun(
  runs: RunStore,
  inputs: ResultInputs,
  carriedSources: ReadonlyMap<string, string> | undefined
): void {
  runs.update(current => adoptCarriedInputs(current, inputs, carriedSources));
}

/**
 * Reveals the destination after its drawings and their layout agree across consecutive paints.
 * @sideEffect Observes the destination and schedules animation frames until it is ready.
 */
function watchDrawingDestination(root: HTMLElement, runs: RunStore, reveal: () => void): () => void {
  const frames = new Set<number>();
  const schedule = (previousHeight: number | undefined): void => {
    for (const frame of frames) {
      cancelAnimationFrame(frame);
    }
    frames.clear();
    const frame = requestAnimationFrame(() => {
      frames.delete(frame);
      if (checkHasPendingView(root, runs) || checkHasPendingFigure(root)) {
        return;
      }
      const height = root.getBoundingClientRect().height;
      if (height === previousHeight) {
        reveal();
        return;
      }
      schedule(height);
    });
    frames.add(frame);
  };
  const changes = new MutationObserver(() => {
    if (frames.size === 0) {
      schedule(undefined);
    }
  });
  changes.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-pending', 'data-view-ready']
  });
  const sizes = new ResizeObserver(() => schedule(undefined));
  sizes.observe(root);
  schedule(undefined);
  return () => {
    changes.disconnect();
    sizes.disconnect();
    for (const frame of frames) {
      cancelAnimationFrame(frame);
    }
  };
}

function checkHasPendingView(root: HTMLElement, runs: RunStore): boolean {
  for (const figure of root.querySelectorAll('[data-view-ready="false"]')) {
    if (!checkCanAffectViewport(figure)) {
      continue;
    }
    const name = figure.getAttribute('data-view-cell');
    const run = name === null ? undefined : runs.read().cells.get(name);
    if (run?.status === 'running' || run?.status === 'finished') {
      return true;
    }
  }
  return false;
}

function checkHasPendingFigure(root: HTMLElement): boolean {
  for (const figure of root.querySelectorAll('figure[data-pending="true"]')) {
    if (!checkCanAffectViewport(figure)) {
      continue;
    }
    if (figure.querySelector('[data-recorded-height], img[data-recorded-figure]') === null) {
      return true;
    }
  }
  return false;
}

/** Earlier drawings can move visible content, while later cells keep their demand-driven admission. */
function checkCanAffectViewport(figure: Element): boolean {
  return (
    figure.closest('[data-reader-hidden="true"]') === null &&
    figure.getBoundingClientRect().top < window.innerHeight
  );
}

function describeBlockedRun(plan: RunPlan, reason: string, problems: readonly CellProblem[]): string {
  const errors = problems.filter(problem => problem.isTypeError).length;
  if (plan.kind !== 'blocked' || errors === 0) {
    return reason;
  }
  const count = errors === 1 ? '1 type error' : `${errors} type errors`;
  return `Run stopped. ${count}.`;
}

function readOpenRows(
  state: EditorState,
  notebookId: string,
  checking: NotebookChecking
): readonly CellRow[] | undefined {
  if (!checking.isOpen || selectShape(state, notebookId) === undefined) {
    return undefined;
  }
  return selectRows(state);
}

/** @sideEffect Opens the notebook's shape, checks and prepared prose together in the store. */
function publishNotebookOpening(
  store: EditorStore,
  notebookId: string,
  openingId: string,
  notebook: Notebook,
  text: ArticleText
): void {
  store.dispatch(notebookLaidOut({id: notebookId, openingId, notebook}));
  store.dispatch(notebookOpened(notebook.cells.map(cell => cell.name)));
  for (const [cellId, template] of text.templates) {
    store.dispatch(textPrepared({notebookId, cellId, ...template}));
  }
}

/** A citation jumps to its source only while the notebook is being edited. */
function readCitationClick(
  mode: NotebookMode,
  onCitationClick: (event: MouseEvent<HTMLDivElement>) => void
): ((event: MouseEvent<HTMLDivElement>) => void) | undefined {
  return mode === 'edit' ? onCitationClick : undefined;
}

function readCellLanguageService(row: CellRow, forCell: (cellId: string) => CellLanguageService) {
  if (isDataCell(row.cell)) {
    return undefined;
  }
  return forCell(row.id);
}

/**
 * Focuses a notebook's first cell as its editor arrives, once, when this page just started the
 * notebook. The author's own press or key before then wins, as for any focus waiting on an editor, and
 * so does a field they reached another way, such as by a screen reader or dictation, so what they type
 * there stays there.
 * @sideEffect Forgets the notebook's freshness and asks the editors for the focus.
 */
function focusFreshNotebook(
  isFresh: boolean,
  {
    notebookStore,
    notebookId,
    notebook,
    editors
  }: {
    readonly notebookStore: NotebookStore;
    readonly notebookId: string;
    readonly notebook: Notebook;
    readonly editors: EditorRegistry;
  }
): void {
  const first = notebook.cells[0];
  if (!isFresh || first === undefined) {
    return;
  }
  forgetFreshNotebook(notebookStore, notebookId);
  editors.focusOnLoad(first.name, () => checkIsAuthorInput(document.activeElement));
}

/** @sideEffect Focuses the title without selecting its text. */
function focusMountedTitle(field: HTMLTextAreaElement | null): void {
  if (field === null) {
    throw new Error('The title field is not mounted.');
  }
  field.focus();
}

async function runCheckedNotebook(
  checked: NotebookCheck,
  checking: NotebookChecking,
  openings: number,
  request: RunRequest,
  checkNow: () => NotebookCheck,
  startCheckedRun: StartCheckedRun,
  runs: RunStore
): Promise<void> {
  const outcome = await checked.pending;
  const full = await readFullRunPlan(checked, outcome);
  const sources =
    full.kind === 'run' || full.admission !== undefined
      ? await (checked.runSources ??= readRunSources(checked.notebook.cells))
      : NO_RUN_SOURCES;
  if (!checking.isOpen || checking.openings !== openings) {
    return;
  }
  const current = readReplacementNotebookCheck(checked, checking, checkNow);
  if (current !== undefined) {
    return runCheckedNotebook(current, checking, openings, request, checkNow, startCheckedRun, runs);
  }
  const targets = readRunTargets(checking, request, runs);
  const plan =
    targets === 'every cell' ? full : await planRun(outcome, checked.notebook, 'captured', targets);
  const active = checking.running ?? request;
  const pressedReason = await computePressedRunReason(outcome, checked.notebook, plan, targets, active);
  await startCheckedRun(checked, plan, sources, request, pressedReason);
}

/** A held manual request keeps its refusal while automatic work still runs. */
async function computePressedRunReason(
  outcome: CheckOutcome,
  notebook: Notebook,
  plan: RunPlan,
  targets: RunTargets,
  request: RunRequest
): Promise<string | undefined> {
  if (
    request.trigger !== 'press' ||
    request.pressedIn === undefined ||
    targets === 'every cell' ||
    plan.kind !== 'run' ||
    !plan.satOut.includes(request.pressedIn)
  ) {
    return undefined;
  }
  const pressed = await planRun(outcome, notebook, 'captured', {
    cells: [request.pressedIn],
    lastRunSignatureByCell: targets.lastRunSignatureByCell
  });
  return pressed.kind === 'blocked' ? pressed.reason : undefined;
}

function readRunTargets(checking: NotebookChecking, request: RunRequest, runs: RunStore): RunTargets {
  const active = checking.running ?? request;
  if (active.trigger !== 'edit' && active.pressedIn === undefined) {
    return 'every cell';
  }
  const names = Array.from(active.targets);
  if (active.pressedIn !== undefined && !active.targets.has(active.pressedIn)) {
    names.push(active.pressedIn);
  }
  return {
    cells: names,
    lastRunSignatureByCell: readPlannedSignatures(runs.read())
  };
}

/**
 * The draft observer and run requests share a complete plan, never a targeted one.
 * @sideEffect Caches the complete plan on `checked`.
 */
function readFullRunPlan(checked: NotebookCheck, outcome: CheckOutcome): Promise<RunPlan> {
  return (checked.plan ??= planRun(outcome, checked.notebook, 'captured', 'every cell'));
}

/** @sideEffect Starts a check when newer edits have no current check to reuse. */
function readReplacementNotebookCheck(
  checked: NotebookCheck,
  checking: NotebookChecking,
  checkNow: () => NotebookCheck
): NotebookCheck | undefined {
  if (checked.editCount === checking.editCount) {
    return undefined;
  }
  const latest = checking.latest;
  return latest?.editCount === checking.editCount ? latest : checkNow();
}

/** @sideEffect Caches current prose and publishes its prepared view. */
function publishCurrentText(
  state: EditorState,
  dispatch: EditorDispatch,
  notebookId: string,
  renderedRow: CellRow,
  sources: ReadonlyMap<string, string>,
  template: PreparedTextTemplate | undefined,
  templates: Map<string, PreparedTextTemplate>
): void {
  const cellId = renderedRow.id;
  const row = selectShape(state, notebookId)?.rows.entities[cellId];
  if (!isTextCell(row?.cell)) {
    return;
  }
  const source = sources.get(row.cell.name) ?? row.cell.source;
  if (source !== renderedRow.cell.source) {
    return;
  }
  if (template === undefined) {
    dispatch(textUnprepared({notebookId, cellId}));
    return;
  }
  if (source !== template.source) {
    return;
  }
  templates.set(row.cell.name, template);
  publishPreparedText(state, dispatch, notebookId, cellId, template);
}

/** @sideEffect Dispatches a changed prose template. */
function publishPreparedText(
  state: EditorState,
  dispatch: EditorDispatch,
  notebookId: string,
  cellId: string,
  template: PreparedTextTemplate
): void {
  const prepared = selectPreparedTextCell(state, notebookId, cellId);
  if (prepared?.source === template.source && prepared.marks === template.marks) {
    return;
  }
  dispatch(
    textPrepared({
      notebookId,
      cellId,
      source: template.source,
      marks: template.marks,
      notes: template.notes,
      headings: template.headings
    })
  );
}

/**
 * The check with the problems a cell's editor underlines: the compiler's, then the query's, the
 * packages' and the diagrams' while current.
 */
function computeUnderlinedCheck(
  checked: CheckedCell | undefined,
  added: readonly (TextCellProblems | undefined)[]
): CheckedCell | undefined {
  return checked === undefined
    ? undefined
    : {...checked, problems: [...computeNotebookCellProblems(checked, added)]};
}

/** Data cells edit source and schema together. CodeMirror owns a code cell's live text. */
function computeCellSource(
  cell: Cell,
  checked: CheckedCell | undefined,
  readSource: () => string,
  links: CellEditorLinks,
  changes: SourceChanges,
  onActionsChange: (actions: DataGridActions | undefined) => void,
  example: (() => void) | undefined
): ReactNode {
  if (isDataCell(cell)) {
    return (
      <DataCellBody cell={cell} onChange={changes.onData} links={links} onActionsChange={onActionsChange} />
    );
  }
  if (cell.shell !== undefined) {
    return (
      <ViewCellEditors
        cell={cell}
        shell={cell.shell}
        readSource={readSource}
        problems={checked?.problems ?? NO_PROBLEMS}
        checkedSource={checked?.source}
        links={links}
        onShellChange={changes.onShell}
      />
    );
  }
  return (
    <CellEditor
      cell={cell}
      example={example}
      readSource={readSource}
      problems={checked?.problems ?? NO_PROBLEMS}
      checkedSource={checked?.source}
      links={links}
    />
  );
}

/** Whether a check of `next` reads what the check of `previous` read, so its count still holds. */
function checkReadsSameInputs(previous: Notebook | undefined, next: Notebook): boolean {
  if (previous === undefined || previous.cells.length !== next.cells.length) {
    return false;
  }
  const isSameCells = previous.cells.every((cell, index) => {
    const other = next.cells[index];
    return cell.name === other?.name && cell.language === other.language && cell.source === other.source;
  });
  return isSameCells && JSON.stringify(previous.lock) === JSON.stringify(next.lock);
}

/** `edits`, which don't overlap and are made against `source`, applied to it. */
function applyCellEdits(source: string, edits: readonly CellEdit[]): string {
  return edits
    .toSorted((a, b) => b.from - a.from)
    .reduce((text, edit) => `${text.slice(0, edit.from)}${edit.insert}${text.slice(edit.to)}`, source);
}

/** @sideEffect Resolves a pending key against current metadata before focusing the sources editor. */
function revealPendingSource(navigation: SourceNavigation): void {
  const key = navigation.pendingKey;
  if (key === undefined || !navigation.isCurrent) {
    return;
  }
  const entry = navigation.text?.sources.get(key);
  if (entry === undefined) {
    navigation.pendingKey = undefined;
    navigation.editors.consumeFocus(SOURCE_FOCUS_OWNER);
    return;
  }
  if (navigation.view === undefined) {
    return;
  }
  navigation.pendingKey = undefined;
  navigation.view.reveal(
    createSourceEditorSpanMapper(navigation.source)(entry),
    navigation.editors.consumeFocus(SOURCE_FOCUS_OWNER),
    `Source ${key} selected in Sources.`
  );
}

/** Why a run can't start, or `undefined` when it can. */
/** A run of every cell says why it can't go by count, and a run of one cell names the cells to fix. */
function readNoticeForm(request: RunRequest): 'count' | 'names' {
  return request.pressedIn === undefined ? 'count' : 'names';
}

/**
 * Why a run can't go, by count for a run of every cell, whose notice is the one line above the cells,
 * and by name for a run of one cell, which says which to fix.
 */
function computeBlockedReason(
  plan: RunPlan,
  runtime: RuntimeHost | undefined,
  form: 'count' | 'names'
): string | undefined {
  if (plan.kind === 'blocked') {
    return form === 'count' ? (plan.countReason ?? plan.reason) : plan.reason;
  }
  return runtime === undefined
    ? 'This notebook stopped running. Reload the page to start it again.'
    : undefined;
}

/**
 * The notebook as it stands: its shape from the store once the store holds it, and each cell's live
 * text from its editor.
 */
function composeNotebook(
  notebook: Notebook,
  shape: NotebookShape | undefined,
  sources: ReadonlyMap<string, string>
): Notebook {
  const opened = {
    title: notebook.title,
    summary: notebook.summary,
    preview: notebook.preview,
    references: notebook.references
  };
  const {title, summary, preview, references} = shape ?? opened;
  const cells = shape === undefined ? notebook.cells : listShapeCells(shape);
  return {
    ...notebook,
    title,
    summary,
    preview,
    references,
    lock: shape?.lock === undefined ? notebook.lock : {...notebook.lock, ...shape.lock},
    cells: cells.map(cell => ({...cell, source: sources.get(cell.name) ?? cell.source}))
  };
}

/**
 * Reserves a tab on the gesture, before a definition query can outlive Safari's popup permission.
 * @sideEffect Opens a browser tab, then navigates it or closes it if no external definition was found.
 */
function prepareNodeDefinition(
  resolve: ((specifier: string, name: string | undefined) => string | undefined) | undefined
): {
  readonly open: (specifier: string, name: string | undefined) => string | undefined;
  readonly close: () => void;
} {
  const tab = resolve === undefined ? null : window.open('about:blank', NEW_TAB);
  const state = {navigated: false};
  if (tab !== null) {
    tab.opener = null;
  }
  return {
    open: (specifier, name) => {
      const href = resolve?.(specifier, name);
      if (href === undefined) {
        return `This is defined in ${specifier}, which can’t be opened here.`;
      }
      if (tab === null) {
        return 'The browser blocked the definition tab. Allow popups to open it.';
      }
      tab.location.href = href;
      state.navigated = true;
      return undefined;
    },
    close: () => {
      if (!state.navigated) {
        tab?.close();
      }
    }
  };
}

function checkHasTypeError(state: EditorState, cellName: string): boolean {
  const problems = selectCell(state, cellName)?.checked?.problems ?? [];
  return problems.some(problem => problem.severity === 'error');
}

/** The notebook's cells as opened, each drawn by its name as opened. */
function computeOpeningRows(notebook: Notebook): readonly CellRow[] {
  return notebook.cells.map(cell => ({id: cell.name, cell}));
}

function findCellRow(list: HTMLElement | null, cellName: string): Element | null | undefined {
  return list?.querySelector(`[data-cell="${CSS.escape(cellName)}"]`);
}

/**
 * Cells a rename kept take the admitted signatures as what they last ran with. A run checked before
 * the rename carries none of their new names, which wait for the next.
 * @sideEffect Updates `runs` and empties the admitted names from `checking.rekeyedCells`.
 */
function adoptRekeyedSignatures(
  checking: NotebookChecking,
  runs: RunStore,
  plan: RunAdmission,
  checkIsKept: (name: string) => boolean
): void {
  const rekeyed = [...checking.rekeyedCells].filter(name => plan.signatureByCell.has(name));
  for (const name of rekeyed) {
    checking.rekeyedCells.delete(name);
  }
  const kept = rekeyed.filter(checkIsKept);
  runs.update(current => adoptRunSignatures(current, kept, plan.signatureByCell));
}

/** A run a rename can keep: it ran, it isn't running, and its own code hasn't changed since. */
function checkIsSettled(run: CellRun | undefined): boolean {
  return run !== undefined && run.status !== 'idle' && run.status !== 'running' && run.outdated !== 'code';
}

/** @sideEffect Moves `map`'s entry at `from` to `to`. */
function moveKey<T>(map: Map<string, T>, from: string, to: string): void {
  const value = map.get(from);
  map.delete(from);
  if (value !== undefined) {
    map.set(to, value);
  }
}

function readSources(notebook: Notebook): Map<string, string> {
  return new Map(notebook.cells.map(cell => [cell.name, cell.source]));
}

/** Each cell's problems, placed once per check, so a render never places them again. */
function placeProblems(
  outcome: CheckOutcome,
  sources: ReadonlyMap<string, string>
): Record<string, CheckedCell> {
  const problems = outcome.kind === 'checked' ? outcome.result.problems : [];
  return Object.fromEntries(
    [...sources].map(([cellName, source]) => [
      cellName,
      {problems: [...computeCellProblems(problems, cellName, source)], source}
    ])
  );
}

/** A settled check as a host reads it. */
function computeCheckReadiness(
  outcome: CheckOutcome,
  summary: CheckSummary
): Exclude<DraftCheckReadiness, {kind: 'checking'}> {
  // A host can act on a checker that never answered no differently from one that failed.
  if (summary.kind !== 'checked') {
    return {kind: 'crashed', cause: 'type-checker', message: summary.message};
  }
  const problems = outcome.kind === 'checked' ? outcome.result.problems : [];
  const errors = problems.filter(checkStopsPublish);
  const isEveryErrorATypeError = errors.every(problem => checkIsTypeCheckerCode(problem.code));
  return {...summary, isEveryErrorATypeError};
}

/** What the notebook's line says of a check, without its build, which stays out of the store. */
function summarizeCheck(outcome: CheckOutcome): CheckSummary {
  if (outcome.kind === 'crashed' || outcome.kind === 'unanswered') {
    return {kind: outcome.kind, message: outcome.message};
  }
  const {problems} = outcome.result;
  return {
    kind: 'checked',
    errorCount: problems.filter(checkStopsPublish).length,
    notebookProblem: problems.find(problem => problem.kind === 'notebook' && checkStopsRun(problem))?.message
  };
}

function checkIsCurrentPreview(
  owner: NotebookChecking,
  openings: number,
  editCount: number,
  shape: NotebookShape,
  store: EditorStore,
  notebookId: string
): boolean {
  return (
    checkIsOpeningCurrent(owner, openings) &&
    owner.editCount === editCount &&
    checkIsSamePreviewDraft(shape, selectShape(store.getState(), notebookId), owner.recordedRows)
  );
}

function checkIsSamePreviewDraft(
  before: NotebookShape,
  after: NotebookShape | undefined,
  recordedRows: NotebookChecking['recordedRows']
): boolean {
  if (after === undefined) {
    return false;
  }
  if (!checkIsRecordedFrom(before.rows, after.rows, recordedRows)) {
    return false;
  }
  return PREVIEW_DRAFT_FIELDS.every(field => field === 'rows' || before[field] === after[field]);
}

/** Whether `after` is `before`, or `before` with only runs' recordings since. */
function checkIsRecordedFrom(
  before: NotebookShape['rows'],
  after: NotebookShape['rows'],
  recordedRows: NotebookChecking['recordedRows']
): boolean {
  if (after === before) {
    return true;
  }
  const from = recordedRows.get(after);
  return from !== undefined && checkIsRecordedFrom(before, from, recordedRows);
}

function readArticleProblems(
  cells: readonly ArticleCell[],
  text: ArticleText,
  state: EditorState
): ArticleProblems {
  const problems = new Map<string, readonly CellProblem[]>();
  for (const {id, cell} of cells) {
    const checked = selectCell(state, cell.name)?.checked;
    const compiled = checked?.source === cell.source ? checked.problems : NO_PROBLEMS;
    const current = mergeCellProblems(compiled, text.notebook.cells.get(id)?.problems ?? NO_PROBLEMS);
    if (current.length > 0) {
      problems.set(cell.name, current);
    }
  }
  return problems;
}

function readRunAdmission(plan: RunPlan | undefined): RunAdmission | undefined {
  if (plan === undefined) {
    return undefined;
  }
  return plan.kind === 'run' ? plan : plan.admission;
}

/** The article Preview shows, which Edit has none of. */
function readModeArticle(
  mode: NotebookMode,
  snapshot: ArticleSnapshot | undefined
): ArticleSnapshot | undefined {
  return mode === 'read' ? readPreparedArticle(snapshot) : undefined;
}

function readPreparedArticle(snapshot: ArticleSnapshot | undefined): ArticleSnapshot {
  if (snapshot === undefined) {
    throw new Error('Preview rendered without its prepared notebook.');
  }
  return snapshot;
}

/** @sideEffect Retires restored fields and binds this opening to its newly admitted manifest. */
function recordRunAdmission(
  checking: NotebookChecking,
  runtime: RuntimeHost,
  admission: RunAdmission,
  editCount: number
): void {
  const names = new Set(admission.executed);
  for (const name of names) {
    checking.restoringCells.delete(name);
  }
  checking.restoreRuntime = undefined;
  checking.admittedRuntime = runtime;
  checking.admittedNames = names;
  // Views that sit out a selective run still need their replacement frame drawn after a mode switch.
  checking.admittedCells = admission.cells;
  checking.lastRunEditCount = editCount;
}

function checkIsOpeningCurrent(owner: NotebookChecking, openings: number): boolean {
  return owner.isOpen && owner.openings === openings;
}

/** @sideEffect Commits the active author field before capturing its draft. */
function blurAuthorInput(): void {
  const active = document.activeElement;
  if (checkIsAuthorInput(active)) {
    active.blur();
  }
}

function checkIsAuthorInput(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && (element.matches('input, textarea') || element.isContentEditable);
}

/** @sideEffect Keeps a reader gesture from yielding this Preview to a saved update. */
function notePreviewGesture(
  event: {target: EventTarget},
  mode: NotebookMode,
  list: HTMLElement | null,
  checking: RefObject<NotebookChecking>
): void {
  if (mode === 'read' && event.target instanceof Node && list?.contains(event.target)) {
    checking.current.hasReaderActivity = true;
  }
}

function checkIsPreviewUndisturbed(page: PresentationPage): boolean {
  const active = document.activeElement;
  return (
    !page.checking.current.hasReaderActivity &&
    window.getSelection()?.isCollapsed !== false &&
    !(active instanceof Element && page.listRef.current?.contains(active)) &&
    page.checking.current.presentation === 'read'
  );
}

function checkIsIdlePreview(page: PresentationPage): boolean {
  const run = page.runs.read();
  return (
    checkIsPreviewUndisturbed(page) &&
    page.checking.current.running === undefined &&
    run.preparing.size === 0 &&
    run.pendingRunId === undefined &&
    [...run.cells.values()].every(
      cell =>
        cell.status !== 'running' &&
        cell.picks.revision === 0 &&
        cell.controls.every(control => control.kind !== 'play' || !control.isPlaying)
    )
  );
}

/** @sideEffect Prepares and admits one exact draft, then commits only its still-current opening. */
async function enterPreview(
  page: PresentationPage,
  idPrefix: string,
  publish: (snapshot: ArticleSnapshot) => void,
  intent: 'press' | 'follow',
  targets: readonly string[],
  checkCanRefresh: () => boolean
): Promise<boolean> {
  const owner = page.checking.current;
  const {openings, editCount} = owner;
  const state = page.store.getState();
  const shape = selectShape(state, page.notebookId);
  if (shape === undefined) {
    throw new Error('This notebook is no longer open.');
  }
  const requireCurrent = (): void => {
    if (!checkIsCurrentPreview(owner, openings, editCount, shape, page.store, page.notebookId)) {
      throw new Error('The notebook changed. Open Preview again.');
    }
  };
  const document = page.readNotebook();
  const cells = readPreviewCells(document, selectRows(state));
  const previous = readCachedTemplates(cells, page.templates.current);
  const text = await prepareArticleText({cells, references: document.references, idPrefix, previous});
  requireCurrent();
  if (!checkCanRefresh()) {
    return false;
  }
  page.retireSavedCells();
  page.onAdmissionChange('read');
  if (owner.lastRunEditCount !== editCount) {
    await page.runNotebook(intent === 'follow' ? 'edit' : 'load', targets);
  }
  const planned = await owner.latest?.plan;
  requireCurrent();
  if (!checkCanRefresh()) {
    return false;
  }
  rememberPreparedTemplates(cells, text.templates, page.templates.current);
  const admission = readRunAdmission(planned);
  publish({
    cells,
    text,
    problems: readArticleProblems(cells, text, page.store.getState()),
    imports: admission?.imports
  });
  page.setMode('read');
  return true;
}

function readPreviewCells(notebook: Notebook, rows: readonly CellRow[]): readonly ArticleCell[] {
  return notebook.cells.map((cell, index): ArticleCell => {
    const row = rows[index];
    if (row?.cell.name !== cell.name) {
      throw new Error('The notebook changed while Preview was being prepared.');
    }
    return {id: row.id, cell};
  });
}

function readCachedTemplates(
  cells: readonly ArticleCell[],
  templates: ReadonlyMap<string, PreparedTextTemplate>
): ReadonlyMap<string, PreparedTextTemplate> {
  const previous = new Map<string, PreparedTextTemplate>();
  for (const entry of cells) {
    const template = templates.get(entry.cell.name);
    if (template !== undefined) {
      previous.set(entry.id, template);
    }
  }
  return previous;
}

/** @sideEffect Retains prepared prose by its author cell name for the next presentation. */
function rememberPreparedTemplates(
  cells: readonly ArticleCell[],
  templates: ReadonlyMap<string, PreparedTextTemplate>,
  cache: Map<string, PreparedTextTemplate>
): void {
  for (const entry of cells) {
    const template = templates.get(entry.id);
    if (template !== undefined) {
      cache.set(entry.cell.name, template);
    }
  }
}

function NotebookHeading({
  mode,
  hero,
  changeHero,
  notices,
  titleRef
}: {
  mode: NotebookMode;
  hero: Pick<Notebook, 'title' | 'summary'>;
  changeHero: (change: ReturnType<typeof titleChanged | typeof summaryChanged>) => void;
  notices: ReactNode;
  titleRef: RefObject<HTMLTextAreaElement | null>;
}): ReactNode {
  return (
    <div className={notebookHeading}>
      <div className={heroRegion} {...TYPING_REGION}>
        {mode === 'edit' ? (
          <NotebookHero
            title={hero.title}
            summary={hero.summary}
            onTitleChange={title => changeHero(titleChanged(title))}
            onSummaryChange={summary => changeHero(summaryChanged(summary))}
            titleRef={titleRef}
          />
        ) : (
          <ArticleHeading
            title={hero.title}
            lede={hero.summary}
            lines={hero.summary === '' ? 'text' : 'fields'}
            ledeWidth="full"
          />
        )}
      </div>
      {notices}
    </div>
  );
}

function renderPreviewNotice(presentation: ReturnType<typeof useNotebookPresentation>): ReactNode {
  if (presentation.isPreparing) {
    return (
      <p className={heardOnly} role="status">
        Preparing preview…
      </p>
    );
  }
  if (presentation.problem === undefined) {
    return renderStalePreview(presentation);
  }
  return (
    <div role="alert">
      <p>{presentation.problem}</p>
      <Button onPress={() => presentation.onModeChange('read')}>Retry preview</Button>
    </div>
  );
}

/** The line Preview shows while the editor holds edits made after it, with a way to bring it up to date. */
function renderStalePreview(presentation: ReturnType<typeof useNotebookPresentation>): ReactNode {
  if (!presentation.isStale) {
    return undefined;
  }
  return (
    <div className={stalePreview}>
      <p>{STALE_PREVIEW}</p>
      <Button variant="secondary" size="sm" onPress={presentation.onUpdate}>
        Update preview
      </Button>
    </div>
  );
}

/** @sideEffect Changes the live presentation and admits its held cells when editing resumes. */
function changeRuntimePresentation(
  owner: NotebookChecking,
  runtime: RuntimeHost | undefined,
  mode: NotebookMode
): void {
  owner.presentation = mode;
  if (
    mode !== 'edit' ||
    runtime === undefined ||
    owner.admittedRuntime !== runtime ||
    owner.admittedNames.size === 0
  ) {
    return;
  }
  runtime.startCells(Array.from(owner.admittedNames));
}

/** @sideEffect Keeps queued target identity attached to a renamed cell. */
function moveRunTargetName(checking: NotebookChecking, from: string, to: string): void {
  if (checking.heldDataTargets.delete(from)) {
    checking.heldDataTargets.add(to);
  }
  const pending = checking.running;
  if (pending?.targets.delete(from)) {
    pending.targets.add(to);
  }
  if (pending?.pressedIn === from) {
    pending.pressedIn = to;
  }
}

/** @sideEffect Consumes only data edits covered by the accepted run's snapshot. */
function consumeDataTargets(
  checking: NotebookChecking,
  executed: ReadonlySet<string>,
  rows: readonly CellRow[] | undefined,
  editCount: number
): void {
  for (const name of executed) {
    checking.heldDataTargets.delete(name);
  }
  for (const row of rows ?? []) {
    const name = row.cell.name;
    if (executed.has(name) && (checking.lastEditByCell.get(name) ?? 0) <= editCount) {
      checking.editedDataCellIds.delete(row.id);
    }
  }
}

/** @sideEffect Retains requests whose data blockers have not been repaired yet. */
function retainDataHeldTargets(
  checking: NotebookChecking,
  notebook: Notebook,
  plan: RunPlan,
  request: RunRequest
): void {
  const findIsData = (name: string): boolean =>
    notebook.cells.some(cell => cell.name === name && isDataCell(cell));
  if (plan.kind === 'run') {
    for (const name of plan.satOut) {
      if (findIsData(plan.waitingOnByCell.get(name) ?? name)) {
        checking.heldDataTargets.add(name);
      }
    }
    return;
  }
  const cause = plan.cause;
  if (cause?.kind !== 'type-errors' || !cause.cellNames.every(findIsData)) {
    return;
  }
  retainDataBlockedRequest(checking, notebook, request);
}

/** @sideEffect Retains only the original request's data-held targets. */
function retainDataBlockedRequest(checking: NotebookChecking, notebook: Notebook, request: RunRequest): void {
  if (request.trigger !== 'edit' && request.pressedIn === undefined) {
    for (const cell of notebook.cells) {
      checking.heldDataTargets.add(cell.name);
    }
    return;
  }
  for (const name of request.targets) {
    checking.heldDataTargets.add(name);
  }
  if (request.pressedIn !== undefined) {
    checking.heldDataTargets.add(request.pressedIn);
  }
}

/** @sideEffect Runs all edited data cells and held targets after their shared pause. */
function scheduleDataRun(
  checking: NotebookChecking,
  cellId: string,
  readRows: () => readonly CellRow[] | undefined,
  runTargets: (names: readonly string[]) => void
): void {
  if (!checking.isOpen) {
    return;
  }
  checking.editedDataCellIds.add(cellId);
  window.clearTimeout(checking.dataRunTimer);
  checking.dataRunTimer = window.setTimeout(() => {
    checking.dataRunTimer = undefined;
    const names: string[] = [];
    for (const row of readRows() ?? []) {
      if (checking.editedDataCellIds.has(row.id) || checking.heldDataTargets.has(row.cell.name)) {
        names.push(row.cell.name);
      }
    }
    if (names.length > 0 && checking.isOpen) {
      runTargets(names);
    }
  }, DATA_EDIT_RUN_DEBOUNCE_MS);
}

/** @sideEffect Shows intent before the asynchronous check, until admission or refusal. */
function beginPressedRun(runs: RunStore, cells: readonly Cell[], pressedIn: string | undefined): () => void {
  const requestId = Symbol();
  const preparing = new Set(
    cells.filter(cell => pressedIn === undefined || cell.name === pressedIn).map(cell => cell.name)
  );
  runs.update(current => ({...current, preparing: new Map(current.preparing).set(requestId, preparing)}));
  readRunAnnouncer(runs).silence();
  return () => {
    runs.update(current => {
      const pending = new Map(current.preparing);
      pending.delete(requestId);
      return {...current, preparing: pending};
    });
  };
}

/** @sideEffect Coalesces automatic targets beside the latest explicit press. */
function requestNotebookRun(
  checking: NotebookChecking,
  pressedIn: string | undefined,
  trigger: RunTrigger,
  checkNow: () => NotebookCheck,
  startCheckedRun: StartCheckedRun,
  runs: RunStore,
  targets: readonly string[]
): Promise<void> {
  if (checking.running !== undefined) {
    for (const name of targets) {
      checking.running.targets.add(name);
    }
    if (trigger === 'press') {
      checking.running.pressedIn = pressedIn;
      checking.running.trigger = trigger;
    }
    return checking.running.promise;
  }
  const {openings} = checking;
  const request: RunRequest = {pressedIn, trigger, targets: new Set(targets)};
  const runChecked = (checked: NotebookCheck): Promise<void> =>
    runCheckedNotebook(checked, checking, openings, request, checkNow, startCheckedRun, runs);
  const checked =
    checking.timer !== undefined || checking.latest === undefined || checking.latest.answer === 'unanswered'
      ? checkNow()
      : checking.latest;
  const promise = runChecked(checked).finally(() => {
    if (checking.running?.promise === promise) {
      checking.running = undefined;
    }
  });
  checking.running = {...request, promise};
  return promise;
}

function readHeadingCellName(list: HTMLElement | null, event: KeyboardEvent): string | undefined {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) {
    return undefined;
  }
  const button = target.closest(CELL_NAME_BUTTON_SELECTOR);
  if (button === null || list?.contains(button) !== true) {
    return undefined;
  }
  return button.closest('[data-cell]')?.getAttribute('data-cell') ?? undefined;
}

/** A deferred source follows its row identity through cell renames.
 * @sideEffect The returned writer edits the cell's current source.
 */
function createDeferredCellSource(
  cellId: string,
  before: string,
  after: string,
  page: {
    readonly readRows: () => readonly CellRow[] | undefined;
    readonly sources: ReadonlyMap<string, string>;
    readonly edit: (cellName: string, edits: readonly CellEdit[], history: 'skip') => void;
  }
): Parameters<typeof joinDeferredHistory>[1] {
  const readName = (): string | undefined => page.readRows()?.find(row => row.id === cellId)?.cell.name;
  return {
    before,
    after,
    read: () => {
      const name = readName();
      return name === undefined ? undefined : page.sources.get(name);
    },
    write: next => {
      const name = readName();
      if (name === undefined) {
        throw new Error('The renamed cell is missing.');
      }
      const current = page.sources.get(name);
      if (current === undefined) {
        throw new Error('The renamed source is missing.');
      }
      page.edit(name, [{from: 0, to: current.length, insert: next}], 'skip');
    }
  };
}
