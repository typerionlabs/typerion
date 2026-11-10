/*
 * A notebook's runtime: its hidden frame, the cells it hears are on screen, and the clock ticks it gets
 * while a playing clock can be seen.
 */

import {createRuntimeHost} from '@typerionlabs/runtime';
import type {RuntimeHost, SandboxSeparation, TablePage, TableQuery} from '@typerionlabs/runtime';
import {useEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {checkIsClockPlaying, startTicking} from '#/clockTicks.ts';
import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {applyRuntimeMessage, NO_RUN} from '#/runStates.ts';
import {createRunStore, useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

type ScreenPlace = 'on-screen' | 'off-screen';

/**
 * Starts the runtime once the returned `frameRef` and `listRef` are on the page, and stops it with them.
 * @sideEffect Starts and stops the runtime, observes the list's cells, and ticks playing clocks.
 */
export function useNotebookRuntime(
  sandboxOrigin: string,
  separation: SandboxSeparation
): {
  readonly runs: RunStore;
  readonly runtimeRef: RefObject<RuntimeHost | undefined>;
  readonly frameRef: RefObject<HTMLIFrameElement | null>;
  /** Replaces the iframe as well as its host, clearing the browser's failed module cache. */
  readonly frameKey: number;
  readonly restartRuntime: () => Promise<RuntimeHost | undefined>;
  readonly listRef: RefObject<HTMLOListElement | null>;
  readonly queryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
} {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const runtimeRef = useRef<RuntimeHost | undefined>(undefined);
  const [frameKey, setFrameKey] = useState(0);
  const restartingRef = useRef<
    | {
        readonly promise: Promise<RuntimeHost | undefined>;
        readonly resolve: (runtime: RuntimeHost | undefined) => void;
      }
    | undefined
  >(undefined);
  const [runs] = useState(createRunStore);
  // A table asks again only when its inputs change, including after the runtime is replaced.
  const [queryTable] = useState(
    () =>
      (cellName: string, query: TableQuery): Promise<TablePage | undefined> =>
        runtimeRef.current?.queryTable(cellName, query) ?? Promise.resolve(undefined)
  );
  // The cells on screen. Every cell counts as on screen until the observer first says otherwise.
  const [cellsOnScreen, setCellsOnScreen] = useState<ReadonlySet<string> | undefined>(undefined);
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A notebook rendered without its runtime frame.');
    }
    // A sandbox origin the runtime refuses is the host's mistake, so it throws to the host's error page.
    const runtime = createRuntimeHost(
      frame,
      sandboxOrigin,
      message => runs.update(current => applyRuntimeMessage(current, message)),
      {theme: readFrameTheme(), separation}
    );
    runtimeRef.current = runtime;
    restartingRef.current?.resolve(runtime);
    restartingRef.current = undefined;
    const stopTheme = subscribeToFrameTheme(theme => runtime.setTheme(theme));
    const list = listRef.current;
    if (list === null) {
      throw new Error('A notebook rendered without its cell list.');
    }
    const stopWatching = watchCellsOnScreen(list, (cellName, place) => {
      runtime.setVisible(cellName, place === 'on-screen');
      setCellsOnScreen(current => computeOnScreen(current, cellName, place));
    });
    return () => {
      stopWatching();
      stopTheme();
      runtime.dispose();
      runs.update(current =>
        current.sourcesByRun.size === 0 ? current : {...current, sourcesByRun: NO_RUN.sourcesByRun}
      );
      runtimeRef.current = undefined;
    };
  }, [sandboxOrigin, separation, runs, frameKey]);

  useEffect(
    () => () => {
      restartingRef.current?.resolve(undefined);
      restartingRef.current = undefined;
    },
    []
  );

  /** @sideEffect Mounts a fresh runtime frame and resolves when its host can accept a run. */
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
    setFrameKey(current => current + 1);
    return promise;
  };

  // Off screen, or paused, nothing ticks.
  const isTicking = useRunValue(runs, run => checkIsClockPlaying(run, cellsOnScreen));
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!isTicking || runtime === undefined) {
      return undefined;
    }
    return startTicking(runtime);
  }, [isTicking, frameKey]);

  return {runs, runtimeRef, frameRef, frameKey, restartRuntime, listRef, queryTable};
}

/*
 * Helpers.
 */

/**
 * Calls `onChange` as each cell comes on screen or goes off it, cells added since included. Returns how
 * to stop.
 * @sideEffect Observes the list and its cells.
 */
function watchCellsOnScreen(
  list: HTMLElement,
  onChange: (cellName: string, place: ScreenPlace) => void
): () => void {
  const tracked = new Map<Element, {readonly name: string; readonly place: ScreenPlace}>();
  const update = (cell: Element, name: string, place: ScreenPlace): void => {
    const previous = tracked.get(cell);
    if (previous?.name !== undefined && previous.name !== name) {
      onChange(previous.name, 'off-screen');
    }
    tracked.set(cell, {name, place});
    onChange(name, place);
  };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const name = (entry.target as HTMLElement).dataset.cell;
      if (name !== undefined && list.contains(entry.target)) {
        update(entry.target, name, entry.isIntersecting ? 'on-screen' : 'off-screen');
      }
    }
  });
  const observe = (): void => {
    const cells = new Set(list.querySelectorAll<HTMLElement>('[data-cell]'));
    for (const [cell, previous] of tracked) {
      if (!cells.has(cell as HTMLElement)) {
        observer.unobserve(cell);
        tracked.delete(cell);
        onChange(previous.name, 'off-screen');
      }
    }
    for (const cell of cells) {
      const name = cell.dataset.cell!;
      const previous = tracked.get(cell);
      if (previous === undefined) {
        update(cell, name, 'on-screen');
        observer.observe(cell);
      } else if (previous.name !== name) {
        update(cell, name, previous.place);
      }
    }
  };
  observe();
  const additions = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' || record.target === list)) {
      observe();
    }
  });
  additions.observe(list, {childList: true, attributes: true, attributeFilter: ['data-cell'], subtree: true});
  return () => {
    additions.disconnect();
    observer.disconnect();
  };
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
