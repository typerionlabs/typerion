import {isTextCell} from '@typerionlabs/format/languages';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import type {RuntimeHost, SandboxSeparation} from '@typerionlabs/runtime';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {RecordedViewIdentity, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {AlertNotice, useIsHydrated} from '@typerionlabs/ui';
import {startTransition, useEffect, useEffectEvent, useRef, useState} from 'react';
import type {SyntheticEvent} from 'react';

import {ArticleHeading} from '#/ArticleHeading.tsx';
import {readFigure} from '#/cellRuntimeView.tsx';
import {checkShouldAwaitLive} from '#/DisplayFrame.tsx';
import {watchControlAnchors} from '#/lib/controlAnchors.ts';
import {checkIsPageReloadSpent, claimPageReload} from '#/lib/pageReload.ts';
import {withRunAnnouncer} from '#/lib/runAnnouncerLoad.ts';
import {NotebookArticle} from '#/NotebookArticle.tsx';
import {READING_LANGUAGES, READING_RUNTIME_LANGUAGES} from '#/readerLanguages.ts';
import {NEWER_PAGE, READER_PAGE_VERSION, UNREADABLE_PAGE} from '#/readerPage.ts';
import {openReaderRecording} from '#/readerRecording.ts';
import {createRecordedFigureLoader} from '#/recordedFigures.ts';
import type {LoadRecordedFigure, ReadRecordedFigure} from '#/recordedFigures.ts';
import {sizeRecordedImages} from '#/recordedImages.ts';
import {readRecordedRun} from '#/recordedRun.ts';
import {createRecordedTableQuery} from '#/recordedTables.ts';
import type {ReadRecordedTable} from '#/recordedTables.ts';
import {computeRecordingCells} from '#/recordingCells.ts';
import type {RunSpeech} from '#/runAnnouncer.ts';
import type {RunAdmission} from '#/runPlan.ts';
import {holdForErrors, listUnsentMoveCells} from '#/runStates.ts';
import type {NotebookRun, RunSources} from '#/runStates.ts';
import {RuntimeFrame} from '#/RuntimeFrame.tsx';
import type {
  ArticleProblems,
  ArticleProse,
  LinkedDefinition,
  NotebookReaderSource,
  ReaderMarks,
  ReaderRuntime
} from '#/types/reader.ts';
import {useChangedInputs} from '#/useChangedInputs.ts';
import {useNotebookRuntime} from '#/useNotebookRuntime.ts';
import {css} from '#styled-system/css/index.js';
import {pageBody} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

type ReaderAdmission = {
  readonly runtime: RuntimeHost;
  readonly names: ReadonlySet<string>;
  readonly reach: (cellName: string) => readonly string[];
};

type ReaderRun = {readonly frameKey: number; readonly runId: number};

/** A reader's records as the article and its runs look them up, read once per source. */
type ReaderLookups = {
  readonly text: ArticleProse;
  readonly problems: ArticleProblems;
  readonly sources: RunSources;
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
};

/** What a reader asks of its browser to pick up newer scripts, read only on the client. */
export type ReaderBrowser = {
  readonly reload: () => void;
  readonly sessionStorage: () => Storage | undefined;
  readonly address: () => string;
};

/*
 * Constants.
 */

const NO_RESTORED_CELLS: ReadonlySet<string> = new Set();

/**
 * How a reader's run is asked for: `near` admits cells as they're reached, `reading` admits every cell
 * in reading order without a word, as a page with no record starts, and `all` is a reader's own ask.
 */
type ReaderAsk = 'near' | 'reading' | 'all';

const SPEECH_BY_ASK: Readonly<Record<ReaderAsk, RunSpeech>> = {
  near: 'silent',
  reading: 'silent',
  all: 'summary'
};

const WINDOW_BROWSER: ReaderBrowser = {
  reload: () => window.location.reload(),
  sessionStorage: readSessionStorage,
  address: () => `${window.location.origin}${window.location.pathname}${window.location.search}`
};

/**
 * A prebuilt live article. Changing its immutable source starts a new reader session. A page form of a
 * version this reader doesn't know renders nothing: the page reloads once for newer scripts, then says
 * why it can't be shown. `browser` is the window's own unless a test gives another.
 */
export function NotebookReader({
  source,
  sandboxOrigin,
  separation = 'host',
  browser = WINDOW_BROWSER,
  record,
  recordingIdentity,
  readRecordedTable,
  readRecordedFigure,
  recordedFigureImageURL,
  runtimeFilesOrigin,
  linkedDefinition,
  headingLevel
}: {
  readonly source: NotebookReaderSource;
  readonly sandboxOrigin: string;
  readonly separation?: SandboxSeparation;
  readonly browser?: ReaderBrowser;
  /**
   * The recorded first render of this exact source, which each cell shows until its own run reports.
   * Its caller has checked it against the source.
   */
  readonly record?: RecordedViewSnapshot;
  /**
   * What a record of this page is a record of: the hashes of its source and of the frames' styles, and
   * its cells' names. With it, a page a recorder drives records its own first render.
   */
  readonly recordingIdentity?: RecordedViewIdentity;
  /**
   * Reads a record's whole-table file by its hash, from wherever the host keeps the record. With it, a
   * reader searches, sorts, filters and pages a recorded table before its cell runs.
   */
  readonly readRecordedTable?: ReadRecordedTable;
  /** Reads a record's figure file by its hash. Required for records with deferred figures. */
  readonly readRecordedFigure?: ReadRecordedFigure;
  /** The immutable SVG image of a recorded figure, available to the browser before hydration. */
  readonly recordedFigureImageURL?: (hash: string) => string | undefined;
  /**
   * The one origin that serves the runtimes' pinned files to every notebook, when the host has one. A
   * reader's Python and R then start from it, or from their own kept copy, before any CDN.
   */
  readonly runtimeFilesOrigin?: string;
  /** A definition the page's address names, which the article shows once. */
  readonly linkedDefinition?: LinkedDefinition;
  /** The notebook title's level when embedded under a host page's heading. */
  readonly headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
}) {
  const [session, setSession] = useState(() => ({source, sandboxOrigin, separation, revision: 0}));
  if (
    session.source !== source ||
    session.sandboxOrigin !== sandboxOrigin ||
    session.separation !== separation
  ) {
    setSession({source, sandboxOrigin, separation, revision: session.revision + 1});
  }
  const {version} = source.page;
  if (!Number.isInteger(version)) {
    return <PageRefusal message={UNREADABLE_PAGE} />;
  }
  if (version > READER_PAGE_VERSION) {
    return <NewerPage version={version} browser={browser} />;
  }
  return (
    <ReaderSession
      key={session.revision}
      source={source}
      sandboxOrigin={sandboxOrigin}
      linkedDefinition={linkedDefinition}
      headingLevel={headingLevel}
      separation={separation}
      record={record}
      recordingIdentity={recordingIdentity}
      readRecordedTable={readRecordedTable}
      readRecordedFigure={readRecordedFigure}
      recordedFigureImageURL={recordedFigureImageURL}
      runtimeFilesOrigin={runtimeFilesOrigin}
    />
  );
}

function ReaderSession({
  source,
  sandboxOrigin,
  linkedDefinition,
  headingLevel,
  separation,
  record,
  recordingIdentity,
  readRecordedTable,
  readRecordedFigure,
  recordedFigureImageURL,
  runtimeFilesOrigin
}: {
  readonly source: NotebookReaderSource;
  readonly sandboxOrigin: string;
  readonly linkedDefinition: LinkedDefinition | undefined;
  readonly headingLevel: 1 | 2 | 3 | 4 | 5 | 6 | undefined;
  readonly separation: SandboxSeparation;
  readonly record: RecordedViewSnapshot | undefined;
  readonly recordingIdentity: RecordedViewIdentity | undefined;
  readonly readRecordedTable: ReadRecordedTable | undefined;
  readonly readRecordedFigure: ReadRecordedFigure | undefined;
  readonly recordedFigureImageURL: ((hash: string) => string | undefined) | undefined;
  readonly runtimeFilesOrigin: string | undefined;
}) {
  const lookups = readReaderLookups(source, record?.images);
  const {recordedRun, loadRecordedFigure} = useRecordedFigures({
    record,
    sources: lookups.sources,
    readRecordedFigure,
    recordedFigureImageURL
  });
  const {container, activation, requestedCell, prepare, requestCell, prepareControl} = useReaderActivation(
    source,
    readPassiveRecord(record, recordedRun),
    recordingIdentity
  );
  const session = useNotebookRuntime(
    sandboxOrigin,
    separation,
    'read',
    undefined,
    undefined,
    undefined,
    recordedRun,
    runtimeFilesOrigin,
    activation
  );
  const {
    runs,
    runtimeRef,
    frameRef,
    frameKey,
    restartRuntime,
    listRef,
    queryTable,
    redrawChart,
    inspectValue,
    onStopCell,
    onControlChange,
    onPickRows,
    onMatchRows
  } = session;
  const [queryRecordedTable] = useState(() =>
    createRecordedTableQuery({
      record,
      readRecordedTable,
      readDisplay: cellName => runs.read().cells.get(cellName)?.display,
      queryRuntime: queryTable
    })
  );
  const noteMove = useChangedInputs(runs, source.program.cells, recordedRun);
  const admitted = useRef<ReaderAdmission | undefined>(undefined);
  const [admittedRun, setAdmittedRun] = useState<ReaderRun | undefined>(undefined);
  const runId = readAdmittedRun(admittedRun, frameKey);
  const cells = source.page.cells.map(cell => ({id: cell.name, cell}));

  /** @sideEffect Admits the complete build and associates its exact prose expressions with the run. */
  const runProgram = async (asked: ReaderAsk, cellName?: string): Promise<void> => {
    const runtime = runtimeRef.current;
    if (runtime === undefined) {
      throw new Error('This notebook can’t run right now.');
    }
    // A recording runs every cell rather than waiting for cells to be reached.
    const identity =
      recordingIdentity === undefined ? undefined : {...recordingIdentity, ...computeRecordingCells(source)};
    const recording = await openReaderRecording(identity, source);
    const {admission, preparation} = computeRunAdmission(asked, recording);
    await session.runningRecord.prepareRun(preparation);
    const holdRuns = await loadRunHolds(session.runningRecord.readFrozenCells);
    // Run admission loads after the recorded first view, with the existing asynchronous run preparation.
    const {createReaderCellAdmission, restoreReaderState, runReaderProgram} =
      await import('#/readerProgram.ts');
    if (runtime !== runtimeRef.current) {
      return;
    }
    const restore = readReaderRestoreMode(runtime, admitted.current);
    const program = restoreReaderState(runtime, source.program.cells, runs.read(), restore).map(cell => ({
      ...cell,
      controlRetention: 'reader' as const
    }));
    const plan = await holdRuns({
      cells: program,
      moduleUrlByPackage: lookups.moduleUrlByPackage,
      imports: source.program.imports,
      executed: program.map(cell => cell.name),
      satOut: [],
      waitingOnByCell: new Map(),
      signatureByCell: new Map()
    });
    const reach = await createReaderCellAdmission(
      program,
      source.page.cells.filter(cell => isTextCell(cell)).map(cell => cell.name)
    );
    if (runtime !== runtimeRef.current) {
      return;
    }
    const nextRunId = runReaderProgram(
      session,
      program,
      lookups.moduleUrlByPackage,
      lookups.sources,
      admission,
      source.program.imports,
      sandboxOrigin,
      source.page.files,
      plan.satOut
    );
    if (nextRunId === undefined) {
      return;
    }
    const cellNames = new Set(source.page.cells.map(cell => cell.name));
    withRunAnnouncer(runs, announcer =>
      announcer.expect({runId: nextRunId, speech: SPEECH_BY_ASK[asked], cellNames, cellName})
    );
    recording?.begin(runs, nextRunId, cellName => runtime.exportTable(cellName));
    runs.update(current => holdForErrors(current, plan.waitingOnByCell));
    const names = new Set(plan.executed);
    admitted.current = {runtime, names, reach};
    reachMovedCells(admitted.current, runs.read());
    setAdmittedRun({frameKey, runId: nextRunId});
  };
  useStartReader(frameKey, activation, requestedCell, computeFirstAsk(record), runProgram);

  const runtime: ReaderRuntime = {
    runs,
    sandboxOrigin,
    runtimeKey: frameKey,
    runId,
    onReachCell: cellName => reachAdmittedCell(admitted.current, runtimeRef.current, cellName),
    onRunCell: requestCell,
    onStopCell,
    onControlChange: (cellName, controlId, value) => {
      prepare();
      onControlChange(cellName, controlId, value);
      noteMove(cellName);
      // A reader who moved a control has reached its cell, wherever the cell sits on the page.
      reachAdmittedCell(admitted.current, runtimeRef.current, cellName);
    },
    onQueryTable: queryRecordedTable,
    onRedrawChart: redrawChart,
    onInspectValue: inspectValue,
    onPickRows: (cellName, rowIds) => {
      const outcome = onPickRows(cellName, rowIds);
      prepare();
      noteMove(cellName);
      return outcome;
    },
    onMatchRows: (cellName, match) => {
      const outcome = onMatchRows(cellName, match);
      prepare();
      noteMove(cellName);
      return outcome;
    },
    onRetry: () => {
      prepare();
      void restartRuntime();
    },
    onLoadFigure: withLiveFigureFallback(loadRecordedFigure, prepare)
  };
  return (
    <div
      ref={container}
      className={readerColumn}
      onPointerOverCapture={prepareControl}
      onPointerDownCapture={prepareControl}
      onFocus={prepareControl}
      onTouchStartCapture={prepareControl}
    >
      <ReaderHeading page={source.page} level={headingLevel} />
      <NotebookArticle
        cells={cells}
        text={lookups.text}
        problems={lookups.problems}
        runtime={runtime}
        listRef={listRef}
        enginePrestart={{
          imports: source.program.imports,
          onPreload: language => admitted.current?.runtime.preloadEngine(language)
        }}
        linkedDefinition={linkedDefinition}
      />
      <RuntimeFrame key={frameKey} ref={frameRef} />
    </div>
  );
}

function ReaderHeading({
  page,
  level
}: {
  readonly page: NotebookReaderSource['page'];
  readonly level: 1 | 2 | 3 | 4 | 5 | 6 | undefined;
}) {
  return (
    // A stable hook for a page that heads the notebook itself and hides this region.
    <div className={pageBody({region: 'heading'})} data-reader-heading="">
      <ArticleHeading
        title={page.title}
        lede={page.summary}
        lines={page.summary === '' ? 'text' : 'fields'}
        ledeWidth="full"
        level={level}
      />
    </div>
  );
}

/** A page form newer than this reader: one reload for newer scripts, then why it can't be shown. */
function NewerPage({version, browser}: {readonly version: number; readonly browser: ReaderBrowser}) {
  const isHydrated = useIsHydrated();
  useEffect(() => {
    if (claimPageReload(browser.sessionStorage(), browser.address(), version) === 'reload') {
      browser.reload();
    }
  }, [browser, version]);
  if (!isHydrated || !checkIsPageReloadSpent(browser.sessionStorage(), browser.address(), version)) {
    return null;
  }
  return <PageRefusal message={NEWER_PAGE} />;
}

function PageRefusal({message}: {readonly message: string}) {
  return (
    <AlertNotice>
      <p>{message}</p>
    </AlertNotice>
  );
}

/*
 * Styles.
 */

const readerColumn = css({
  containerName: 'article',
  containerType: 'inline-size',
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook'
});

/*
 * Hooks.
 */

/** @sideEffect Prepares recorded engines on control intent or a recorder's request. */
function useReaderActivation(
  source: NotebookReaderSource,
  record: RecordedViewSnapshot | undefined,
  recordingIdentity: RecordedViewIdentity | undefined
) {
  useEffect(watchControlAnchors, []);
  const container = useRef<HTMLDivElement>(null);
  const [hasIntent, setHasIntent] = useState(false);
  const [requestedCell, setRequestedCell] = useState<{readonly name: string}>();
  // Engine preparation must not interrupt the control's first focus and input.
  const prepare = (): void => startTransition(() => setHasIntent(true));
  useEffect(() => {
    const focusedControl = container.current?.querySelector('[data-cell-controls]:focus-within');
    if (
      (focusedControl !== undefined && focusedControl !== null) ||
      (recordingIdentity !== undefined && Reflect.get(window, PAGE_RECORDER) !== undefined)
    ) {
      setHasIntent(true);
    }
  }, [recordingIdentity]);
  const shouldStart = record === undefined || !checkHasDeferredEngine(source) || hasIntent;
  const activation: 'automatic' | 'held' = shouldStart ? 'automatic' : 'held';
  return {
    container,
    activation,
    requestedCell,
    prepare,
    requestCell: (name: string): void => {
      setHasIntent(true);
      setRequestedCell({name});
    },
    prepareControl: (event: SyntheticEvent): void => {
      if (event.target instanceof Element && event.target.closest('[data-cell-controls]') !== null) {
        prepare();
      }
    }
  };
}

/** @sideEffect Starts admission once wanted, and again for each replacement runtime frame. */
function useStartReader(
  frameKey: number,
  activation: 'automatic' | 'held',
  requestedCell: {readonly name: string} | undefined,
  firstAsk: 'near' | 'reading',
  run: (asked: ReaderAsk, cellName?: string) => Promise<void>
) {
  const start = useEffectEvent(
    () => void run(requestedCell === undefined ? firstAsk : 'all', requestedCell?.name)
  );
  useEffect(() => {
    if (activation === 'automatic') {
      start();
    }
  }, [frameKey, activation, requestedCell]);
}

/** @sideEffect Captures one immutable record and its figure reader for the session. */
function useRecordedFigures({
  record,
  sources,
  readRecordedFigure,
  recordedFigureImageURL
}: {
  record: RecordedViewSnapshot | undefined;
  sources: Parameters<typeof readRecordedRun>[1];
  readRecordedFigure: ReadRecordedFigure | undefined;
  recordedFigureImageURL: ((hash: string) => string | undefined) | undefined;
}) {
  const figureFiles = readRecordedFigure === undefined ? 'unreadable' : 'readable';
  const [recordedRun] = useState(() => readRecordedRun(record, sources, figureFiles, recordedFigureImageURL));
  const [loadRecordedFigure] = useState(() =>
    readRecordedFigure === undefined ? undefined : createRecordedFigureLoader(readRecordedFigure)
  );
  return {recordedRun, loadRecordedFigure};
}

/*
 * Helpers.
 */

/** Recorded Python and SQL stay painted until a control needs their engines, including imported code. */
function checkHasDeferredEngine(source: NotebookReaderSource): boolean {
  return (
    source.page.cells.some(cell => READING_LANGUAGES[cell.language].shouldDeferRecordedEngine === true) ||
    source.program.imports?.notebooks.some(notebook =>
      notebook.cells.some(cell => {
        const language =
          cell.language === undefined ? READING_LANGUAGES.ts : READING_RUNTIME_LANGUAGES[cell.language];
        return language.shouldDeferRecordedEngine === true;
      })
    ) === true
  );
}

/** A replacement runtime must finish admission before its cells can be reached. */
function readAdmittedRun(run: ReaderRun | undefined, frameKey: number): number | undefined {
  return run?.frameKey === frameKey ? run.runId : undefined;
}

function readReaderLookups(
  {program, text, sources, problems}: NotebookReaderSource,
  images: RecordedViewSnapshot['images']
): ReaderLookups {
  return {
    text: {
      templates: new Map(
        Object.entries(text.templates).map(([name, template]) => [
          name,
          {
            ...template,
            html: sizeRecordedImages(template.html, images),
            notes: template.notes.map(note => ({...note, html: sizeRecordedImages(note.html, images)}))
          }
        ])
      ),
      notebook: {...text.notebook, marks: readTextMarks(text.notebook.marks)}
    },
    problems: readMap(problems),
    sources: readMap(sources),
    moduleUrlByPackage: readMap(program.moduleUrlByPackage)
  };
}

function readTextMarks({citations, notes, idPrefix, noteOwners, noteBacklinks}: ReaderMarks): TextMarks {
  return {
    citations: readMap(citations),
    notes: readMap(notes),
    idPrefix,
    noteOwners: readOptionalMap(noteOwners),
    noteBacklinks: readOptionalMap(noteBacklinks)
  };
}

function readReaderRestoreMode(
  runtime: RuntimeHost,
  admitted: ReaderAdmission | undefined
): 'all' | ReadonlySet<string> {
  return admitted?.runtime === runtime ? NO_RESTORED_CELLS : 'all';
}

/**
 * What holds back the readers of frozen cells. Only frozen cells need each cell's imports read, so a run
 * with none admits at once and never loads that parser.
 */
async function loadRunHolds(
  readFrozen: () => ReadonlySet<string>
): Promise<(plan: RunAdmission) => RunAdmission | Promise<RunAdmission>> {
  if (readFrozen().size === 0) {
    return plan => plan;
  }
  const {holdFrozenRuns} = await import('#/runHolds.ts');
  return plan => holdFrozenRuns(plan, readFrozen());
}

/** A record's own keys only, so a cell named for an `Object` member finds nothing it doesn't hold. */
function readMap<Value>(record: Readonly<Record<string, Value>>): ReadonlyMap<string, Value> {
  return new Map(Object.entries(record));
}

function readOptionalMap<Value>(
  record: Readonly<Record<string, Value>> | undefined
): ReadonlyMap<string, Value> | undefined {
  if (record === undefined) {
    return undefined;
  }
  return readMap(record);
}

/** A browser may refuse session storage outright, which reads as having none. */
function readSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** @sideEffect Starts each cell whose control a reader moved before a runtime could take the move. */
function reachMovedCells(admission: ReaderAdmission, run: NotebookRun): void {
  for (const cellName of listUnsentMoveCells(run)) {
    reachAdmittedCell(admission, admission.runtime, cellName);
  }
}

/** @sideEffect Starts a reached cell only in the session that admitted it. */
function reachAdmittedCell(
  admission: ReaderAdmission | undefined,
  runtime: ReaderAdmission['runtime'] | undefined,
  cellName: string
): void {
  if (admission === undefined || admission.runtime !== runtime || !admission.names.has(cellName)) {
    return;
  }
  admission.runtime.startCells(admission.reach(cellName));
}

/** A page with no record has nothing to show until it runs, so it runs whole rather than as it's reached. */
function computeFirstAsk(record: RecordedViewSnapshot | undefined): 'near' | 'reading' {
  return record === undefined ? 'reading' : 'near';
}

/**
 * Which cells a run admits, and which cells a crash held it frees: every one for a reader's or a
 * recording's own ask, and none for a page that starts by itself. A recording admits every cell.
 */
function computeRunAdmission(
  asked: ReaderAsk,
  recording: Awaited<ReturnType<typeof openReaderRecording>>
): {readonly admission: 'near' | 'all'; readonly preparation: 'automatic' | 'every cell'} {
  if (recording !== undefined) {
    return {admission: 'all', preparation: 'every cell'};
  }
  if (asked === 'all') {
    return {admission: 'all', preparation: 'every cell'};
  }
  return {admission: asked === 'near' ? 'near' : 'all', preparation: 'automatic'};
}

function checkHasCompleteRecord(record: RecordedViewSnapshot | undefined): boolean {
  return (
    record !== undefined &&
    record.omitted.length === 0 &&
    (record.unfinishedOutputs === undefined || record.unfinishedOutputs.length === 0)
  );
}

function checkHasLiveOnlyFigure(run: NotebookRun): boolean {
  for (const cell of run.cells.values()) {
    const figure = readFigure(cell.display);
    if (figure !== undefined && checkShouldAwaitLive(figure)) {
      return true;
    }
  }
  return false;
}

function withLiveFigureFallback(
  load: LoadRecordedFigure | undefined,
  prepare: () => void
): LoadRecordedFigure | undefined {
  if (load === undefined) {
    return undefined;
  }
  return async hash => {
    const figure = await load(hash);
    if (figure === undefined) {
      prepare();
    }
    return figure;
  };
}

function readPassiveRecord(
  record: RecordedViewSnapshot | undefined,
  run: NotebookRun | undefined
): RecordedViewSnapshot | undefined {
  if (!checkHasCompleteRecord(record) || run === undefined || checkHasLiveOnlyFigure(run)) {
    return undefined;
  }
  return record;
}
