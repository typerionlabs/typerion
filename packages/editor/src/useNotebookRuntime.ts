/*
 * A notebook's runtime: its hidden frame, the cells it hears are on screen, and the clock ticks it gets
 * while a playing clock can be seen.
 */

import {createRuntimeHost} from '@typerionlabs/runtime';
import type {RuntimeHost} from '@typerionlabs/runtime';
import {useEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {checkIsClockPlaying, startTicking} from '#/clockTicks.ts';
import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {applyRuntimeMessage} from '#/runStates.ts';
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
export function useNotebookRuntime(sandboxOrigin: string): {
  readonly runs: RunStore;
  readonly runtimeRef: RefObject<RuntimeHost | undefined>;
  readonly frameRef: RefObject<HTMLIFrameElement | null>;
  readonly listRef: RefObject<HTMLOListElement | null>;
} {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const runtimeRef = useRef<RuntimeHost | undefined>(undefined);
  const [runs] = useState(createRunStore);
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
      {theme: readFrameTheme()}
    );
    runtimeRef.current = runtime;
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
      runtimeRef.current = undefined;
    };
  }, [sandboxOrigin, runs]);

  // Off screen, or paused, nothing ticks.
  const isTicking = useRunValue(runs, run => checkIsClockPlaying(run, cellsOnScreen));
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!isTicking || runtime === undefined) {
      return undefined;
    }
    return startTicking(runtime);
  }, [isTicking]);

  return {runs, runtimeRef, frameRef, listRef};
}

/*
 * Helpers.
 */

/**
 * Calls `onChange` as each cell comes on screen or goes off it. Returns how to stop.
 * @sideEffect Observes the list's cells.
 */
function watchCellsOnScreen(
  list: HTMLElement,
  onChange: (cellName: string, place: ScreenPlace) => void
): () => void {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const cellName = (entry.target as HTMLElement).dataset.cell;
      if (cellName !== undefined) {
        onChange(cellName, entry.isIntersecting ? 'on-screen' : 'off-screen');
      }
    }
  });
  for (const cell of list.querySelectorAll('[data-cell]')) {
    observer.observe(cell);
  }
  return () => observer.disconnect();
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
