/*
 * A notebook's runtime: its hidden frame, the cells it hears are on screen, and the clock ticks it gets
 * while a playing clock can be seen.
 */

import {createRuntimeHost, createRuntimeFilesPortOpener} from '@typerionlabs/runtime';
import type {
  FileAnswer,
  PackageStores,
  RuntimeHost,
  RuntimeMessage,
  SandboxSeparation,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {checkIsClockPlaying, startTicking} from '#/clockTicks.ts';
import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import type {PinningPage} from '#/lib/pinInstalledPackages.ts';
import {withRunAnnouncer} from '#/lib/runAnnouncerLoad.ts';
import {changeReaderControl, matchRows, pickRows} from '#/readerSession.ts';
import {applyRuntimeLoad, askToStop, listMovesToSend, NO_RUN} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';
import {useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import type {NotebookMode} from '#/types/chrome.ts';
import type {ReaderRuntime} from '#/types/reader.ts';
import {useRunningRecord} from '#/useRunningRecord.ts';
import type {RunningSession} from '#/useRunningRecord.ts';

/*
 * Types.
 */

type ScreenPlace = 'on-screen' | 'off-screen';
type CellSurface = 'shown' | 'omitted';

type PendingRuntime = {
  readonly promise: Promise<RuntimeHost | undefined>;
  readonly resolve: (runtime: RuntimeHost | undefined) => void;
};

type RuntimeRestart = {
  readonly frameKey: number;
  readonly restartRuntime: () => Promise<RuntimeHost | undefined>;
  readonly restartingRef: RefObject<PendingRuntime | undefined>;
};

/*
 * Constants.
 */

/** Why a page with no store behind it, such as a published reader's, refuses a file the lock lists. */
const PUBLISHED_PAGE_READS_NO_FILES = "A published page can't read a notebook's files yet.";

/**
 * Starts the runtime once the returned `frameRef` and `listRef` are on the page, and stops it with them.
 * `readDataFile` reads one of the notebook's files from its store, and a page without one refuses them.
 * `pinningPage` is the page whose lock pins what each R cell's run installed, with its pinner.
 * `initialRun` is what the page shows before the runtime reports, such as a reader's recorded first render.
 * `activation` holds the sandbox unopened while a recorded reader waits for intent.
 * @sideEffect Starts and stops the runtime, observes the list's cells, and ticks playing clocks.
 */
export function useNotebookRuntime(
  sandboxOrigin: string,
  separation: SandboxSeparation = 'host',
  presentation: NotebookMode,
  packageStores?: PackageStores,
  readDataFile?: (sha256: string) => Promise<FileAnswer>,
  pinningPage?: PinningPage,
  initialRun?: NotebookRun,
  runtimeFilesOrigin?: string,
  activation: 'automatic' | 'held' = 'automatic'
): {
  readonly runs: RunStore;
  readonly runningRecord: RunningSession;
  readonly runtimeRef: RefObject<RuntimeHost | undefined>;
  readonly frameRef: RefObject<HTMLIFrameElement | null>;
  /** Replaces the iframe as well as its host, clearing the browser's failed module cache. */
  readonly frameKey: number;
  readonly recoveryKey: number;
  readonly restartRuntime: () => Promise<RuntimeHost | undefined>;
  readonly listRef: RefObject<HTMLOListElement | null>;
  readonly queryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  readonly redrawChart: RuntimeHost['redrawChart'];
  readonly inspectValue: RuntimeHost['inspectValue'];
  readonly onStopCell: ReaderRuntime['onStopCell'];
  readonly onControlChange: ReaderRuntime['onControlChange'];
  readonly onPickRows: ReaderRuntime['onPickRows'];
  readonly onMatchRows: ReaderRuntime['onMatchRows'];
} {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const runtimeRef = useRef<RuntimeHost | undefined>(undefined);
  const runningRecord = useRunningRecord(initialRun);
  const {runs} = runningRecord;
  const restart = useRuntimeRestart(runs);
  const {frameKey, restartRuntime, restartingRef} = restart;
  // Read as a string, so a host that rebuilds its object each render doesn't restart the runtime.
  const packageStoreR = packageStores?.r;
  const {recoveryKey, loseFrame, recoverPackage} = useFrameLoss(runtimeRef, runningRecord, restart);
  // Stable, so a table or an inspector's open levels ask again only when their inputs change, including
  // after the runtime is replaced.
  const [{queryTable, inspectValue}] = useState(() => ({
    queryTable: (cellName: string, query: TableQuery): Promise<TablePage | undefined> =>
      runtimeRef.current?.queryTable(cellName, query) ?? Promise.resolve(undefined),
    inspectValue: ((cellName, exportName, path) =>
      runtimeRef.current?.inspectValue(cellName, exportName, path) ??
      Promise.resolve(undefined)) satisfies RuntimeHost['inspectValue']
  }));
  const redrawChart = useRuntimeChartRedraw(runtimeRef);
  // An effect event, so a new reader each render never restarts the runtime.
  const readStoredFile = useEffectEvent((sha256: string): Promise<FileAnswer> => {
    return (readDataFile ?? refuseFiles)(sha256);
  });
  // An effect event too, so a new page each render never restarts the runtime.
  const hearMessage = useEffectEvent(
    (message: RuntimeMessage, runtimeKey: number, retainedRunIds: ReadonlySet<number>): void => {
      if (message.type === 'cell-packages' && message.ecosystem === 'cran' && pinningPage !== undefined) {
        pinningPage.pin(pinningPage, message.name, message.packages);
      }
      if (message.type === 'cell-package-needs' && pinningPage?.checkIsOpen() === true) {
        pinningPage.hearNeeds(message.needs);
      }
      const before = runs.read();
      runs.receive(message, runtimeKey, retainedRunIds);
      for (const {cellName, controlId, value} of listMovesToSend(before, runs.read(), message)) {
        runtimeRef.current?.setControl(cellName, controlId, value);
      }
      recoverPackage(message, runtimeKey);
    }
  );
  const hearFrameLost = useEffectEvent(loseFrame);
  // The cells on screen. Every cell counts as on screen until the observer first says otherwise.
  const [cellsOnScreen, setCellsOnScreen] = useState<ReadonlySet<string> | undefined>(undefined);
  useEffect(() => {
    if (activation === 'held') {
      return;
    }
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A notebook rendered without its runtime frame.');
    }
    // A sandbox origin the runtime refuses is the host's mistake, so it throws to the host's error page.
    const runtime = createRuntimeHost(
      frame,
      sandboxOrigin,
      message => hearMessage(message, frameKey, runtime.readRetainedRunIds()),
      {
        theme: readFrameTheme(),
        separation,
        packageStores: packageStoreR === undefined ? undefined : {r: packageStoreR},
        readDataFile: sha256 => readStoredFile(sha256),
        onLoadChange: load => runs.update(current => applyRuntimeLoad(current, load)),
        onFrameLost: names => hearFrameLost(names),
        openRuntimeFilesPort: computeRuntimeFilesPortOpener(runtimeFilesOrigin)
      }
    );
    runtimeRef.current = runtime;
    restartingRef.current?.resolve(runtime);
    restartingRef.current = undefined;
    const stopTheme = subscribeToFrameTheme(theme => runtime.setTheme(theme));
    return () => {
      stopTheme();
      runtime.dispose();
      withRunAnnouncer(runs, announcer => announcer.silence());
      runs.update(current => ({
        ...current,
        sourcesByRun: NO_RUN.sourcesByRun,
        lastRunSignatureByCell: NO_RUN.lastRunSignatureByCell,
        signaturesByRun: NO_RUN.signaturesByRun,
        pendingRunId: undefined
      }));
      runtimeRef.current = undefined;
    };
  }, [
    sandboxOrigin,
    separation,
    packageStoreR,
    runtimeFilesOrigin,
    runs,
    frameKey,
    restartingRef,
    activation
  ]);

  // Each presentation owns a different list. The runtime frame and live modules stay in place.
  useEffect(() => {
    if (activation === 'held') {
      return;
    }
    const list = listRef.current;
    const runtime = runtimeRef.current;
    if (list === null || runtime === undefined) {
      throw new Error('A notebook rendered without its runtime or cell list.');
    }
    return watchCellsOnScreen(
      list,
      (cellName, place) => {
        runtime.setVisible(cellName, place === 'on-screen');
        setCellsOnScreen(current => computeOnScreen(current, cellName, place));
      },
      presentation
    );
  }, [sandboxOrigin, separation, frameKey, presentation, activation]);

  useRuntimeClock(runs, runtimeRef, cellsOnScreen, frameKey, activation);

  const onStopCell: ReaderRuntime['onStopCell'] = cellName => {
    runs.update(current => askToStop(current, cellName));
    runtimeRef.current?.stopCell(cellName);
  };
  const onControlChange: ReaderRuntime['onControlChange'] = (cellName, controlId, value) =>
    changeReaderControl(runtimeRef.current, runs, cellName, controlId, value);
  const onPickRows: ReaderRuntime['onPickRows'] = (cellName, rowIds) =>
    pickRows(runtimeRef.current, runs, cellName, rowIds);
  const onMatchRows: ReaderRuntime['onMatchRows'] = (cellName, match) =>
    matchRows(runtimeRef.current, runs, cellName, match);
  return {
    runningRecord,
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
  };
}

/*
 * Hooks.
 */

/** @sideEffect Replaces frames and settles pending restarts on connection or unmount. */
function useRuntimeRestart(runs: RunStore): RuntimeRestart {
  const [frameKey, setFrameKey] = useState(0);
  const restartingRef = useRef<PendingRuntime | undefined>(undefined);
  useEffect(
    () => () => {
      restartingRef.current?.resolve(undefined);
      restartingRef.current = undefined;
    },
    []
  );
  const restartRuntime = (): Promise<RuntimeHost | undefined> => {
    const pending = restartingRef.current;
    if (pending !== undefined) {
      return pending.promise;
    }
    const completion: {resolve?: (runtime: RuntimeHost | undefined) => void} = {};
    const promise = new Promise<RuntimeHost | undefined>(resolve => {
      completion.resolve = resolve;
    });
    if (completion.resolve === undefined) {
      throw new Error('A runtime restart promise did not provide its resolver.');
    }
    restartingRef.current = {promise, resolve: completion.resolve};
    runs.update(current => ({...current, uncaught: undefined}));
    setFrameKey(current => current + 1);
    return promise;
  };
  return {
    frameKey,
    restartRuntime,
    restartingRef
  };
}

/** @sideEffect Replaces lost or failed frames before admitting recovery work. */
function useFrameLoss(
  runtimeRef: RefObject<RuntimeHost | undefined>,
  record: RunningSession,
  restart: RuntimeRestart
): {
  readonly recoveryKey: number;
  readonly loseFrame: (names: readonly string[]) => void;
  readonly recoverPackage: (message: RuntimeMessage, runtimeKey: number) => void;
} {
  const [recoveryKey, setRecoveryKey] = useState(0);
  const packageRetryFrame = useRef<number | undefined>(undefined);
  const loseFrame = (names: readonly string[]): void => {
    record.holdLostCells(names);
    runtimeRef.current?.dispose();
    void restart.restartRuntime().then(runtime => {
      if (runtime !== undefined && runtimeRef.current === runtime) {
        setRecoveryKey(current => current + 1);
      }
    });
  };
  const recoverPackage = (message: RuntimeMessage, runtimeKey: number): void => {
    if (
      runtimeKey === restart.frameKey &&
      restart.restartingRef.current === undefined &&
      message.type === 'cell-failed' &&
      message.cause === 'package-load' &&
      packageRetryFrame.current !== runtimeKey
    ) {
      // The replacement gets one attempt. A manual retry starts a new pair of attempts.
      packageRetryFrame.current = runtimeKey + 1;
      loseFrame([]);
    }
  };
  return {recoveryKey, loseFrame, recoverPackage};
}

/** @sideEffect Ticks a playing clock only while its cell can be seen. */
function useRuntimeClock(
  runs: RunStore,
  runtimeRef: RefObject<RuntimeHost | undefined>,
  cellsOnScreen: ReadonlySet<string> | undefined,
  frameKey: number,
  activation: 'automatic' | 'held'
): void {
  const isTicking = useRunValue(runs, run => checkIsClockPlaying(run, cellsOnScreen));
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (activation === 'held' || !isTicking || runtime === undefined) {
      return undefined;
    }
    return startTicking(runtime);
  }, [activation, isTicking, frameKey, runtimeRef]);
}

/** @sideEffect Refuses redraws completed by a runtime that has since been replaced. */
function useRuntimeChartRedraw(runtimeRef: RefObject<RuntimeHost | undefined>): RuntimeHost['redrawChart'] {
  const [redrawChart] = useState((): RuntimeHost['redrawChart'] => async (cellName, chartId, limits) => {
    const runtime = runtimeRef.current;
    if (runtime === undefined) {
      return undefined;
    }
    try {
      const redraw = await runtime.redrawChart(cellName, chartId, limits);
      return runtimeRef.current === runtime ? redraw : undefined;
    } catch (error) {
      if (runtimeRef.current !== runtime) {
        return undefined;
      }
      throw error;
    }
  });
  return redrawChart;
}

/*
 * Helpers.
 */

/** @throws When `origin` isn't an origin, naming it, so a host's malformed setting fails at once. */
function computeRuntimeFilesPortOpener(
  origin: string | undefined
): (() => Promise<MessagePort | undefined>) | undefined {
  return origin === undefined ? undefined : createRuntimeFilesPortOpener(origin);
}

/** @param _sha256 The pin of a file no store holds here. */
function refuseFiles(_sha256: string): Promise<FileAnswer> {
  return Promise.resolve({kind: 'refused', message: PUBLISHED_PAGE_READS_NO_FILES});
}

/**
 * Calls `onChange` as each cell comes on screen or goes off it, cells added since included. Returns how
 * to stop.
 * @sideEffect Observes the list and its cells.
 */
function watchCellsOnScreen(
  list: HTMLElement,
  onChange: (cellName: string, place: ScreenPlace) => void,
  presentation: NotebookMode
): () => void {
  const tracked = new Map<
    Element,
    {
      readonly name: string;
      readonly place: ScreenPlace;
      readonly surface: CellSurface;
    }
  >();
  let isWatching = true;
  const update = (cell: Element, name: string, place: ScreenPlace, surface: CellSurface): void => {
    const previous = tracked.get(cell);
    if (previous?.name !== undefined && previous.name !== name) {
      onChange(previous.name, 'off-screen');
    }
    tracked.set(cell, {name, place, surface});
    onChange(name, place);
  };
  const observer = new IntersectionObserver(entries => {
    if (!isWatching) {
      return;
    }
    for (const entry of entries) {
      const name = (entry.target as HTMLElement).dataset.cell;
      if (
        name !== undefined &&
        list.contains(entry.target) &&
        computeCellSurface(entry.target, presentation) === 'shown'
      ) {
        update(entry.target, name, entry.isIntersecting ? 'on-screen' : 'off-screen', 'shown');
      }
    }
  });
  const observeSurface = (cell: HTMLElement): void => {
    const name = cell.dataset.cell!;
    const previous = tracked.get(cell);
    const surface = computeCellSurface(cell, presentation);
    if (previous !== undefined && previous.name === name && previous.surface === surface) {
      return;
    }
    if (previous !== undefined) {
      observer.unobserve(cell);
    }
    const previousPlace = previous?.place ?? 'on-screen';
    const place = surface === 'omitted' ? 'on-screen' : previousPlace;
    update(cell, name, place, surface);
    if (surface === 'shown') {
      observer.observe(cell);
    }
  };
  const observe = (): void => {
    if (!isWatching) {
      return;
    }
    const cells = new Set(list.querySelectorAll<HTMLElement>('[data-cell]'));
    for (const [cell, previous] of tracked) {
      if (!cells.has(cell as HTMLElement)) {
        observer.unobserve(cell);
        tracked.delete(cell);
        onChange(previous.name, 'off-screen');
      }
    }
    for (const cell of cells) {
      observeSurface(cell);
    }
  };
  observe();
  const additions = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' || record.target === list)) {
      observe();
    }
  });
  additions.observe(list, {
    childList: true,
    attributes: true,
    attributeFilter: ['data-cell', 'data-reader-section'],
    subtree: true
  });
  return () => {
    isWatching = false;
    additions.disconnect();
    observer.disconnect();
  };
}

/** Omitted article cells keep their clocks available to visible dependents without starting a body. */
function computeCellSurface(cell: Element, presentation: NotebookMode): CellSurface {
  return presentation === 'read' && !cell.hasAttribute('data-reader-section') ? 'omitted' : 'shown';
}

/** `current` with the cell on or off screen, or `current` itself when nothing changed. */
function computeOnScreen(
  current: ReadonlySet<string> | undefined,
  cellName: string,
  place: ScreenPlace
): ReadonlySet<string> {
  const cells = new Set(current);
  if (place === 'on-screen') {
    cells.add(cellName);
  } else {
    cells.delete(cellName);
  }
  return cells.size === current?.size && [...cells].every(name => current.has(name)) ? current : cells;
}
