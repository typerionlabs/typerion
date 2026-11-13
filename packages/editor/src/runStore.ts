/*
 * The runtime's reports, kept outside React and outside Redux, since the runtime is its own engine. Each
 * cell reads only its own run, so a clock's tick that reruns one cell draws that cell alone.
 */

import {useSyncExternalStore} from 'react';

import {forgetRunSignatures, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';

/*
 * Types.
 */

export type RunStore = {
  /** @sideEffect Replaces the run, and tells every reader when it changed. */
  readonly update: (change: (run: NotebookRun) => NotebookRun) => void;
  readonly read: () => NotebookRun;
  readonly subscribe: (onChange: () => void) => () => void;
};

/*
 * Helpers.
 */

export function createRunStore(): RunStore {
  const state = {run: NO_RUN};
  const listeners = new Set<() => void>();
  return {
    update: change => {
      const next = change(state.run);
      if (next === state.run) {
        return;
      }
      state.run = next;
      for (const listener of listeners) {
        listener();
      }
    },
    read: () => state.run,
    subscribe: onChange => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    }
  };
}

/** A renamed cell keeps its displayed run and pending controls until its next run replaces them. */
export function moveRunCellName(run: NotebookRun, from: string, to: string): NotebookRun {
  const cell = run.cells.get(from);
  const cells = new Map(run.cells);
  cells.delete(from);
  if (cell !== undefined) {
    cells.set(to, cell);
  }
  const prefix = `${from}#`;
  const sent = new Map(
    [...run.sent].map(
      ([key, value]) => [key.startsWith(prefix) ? `${to}#${key.slice(prefix.length)}` : key, value] as const
    )
  );
  return {...forgetRunSignatures(run, [from, to]), cells, sent};
}

/** A deleted cell leaves no output or pending reader move for a later reuse of its name. */
export function removeRunCell(run: NotebookRun, cellName: string): NotebookRun {
  const cells = new Map(run.cells);
  cells.delete(cellName);
  const prefix = `${cellName}#`;
  const sent = new Map([...run.sent].filter(([key]) => !key.startsWith(prefix)));
  return {...forgetRunSignatures(run, [cellName]), cells, sent};
}

/** What `read` picks from the run, which re-renders its reader only when it changes. */
export function useRunValue<Value>(store: RunStore, read: (run: NotebookRun) => Value): Value {
  const readValue = (): Value => read(store.read());
  return useSyncExternalStore(store.subscribe, readValue, readValue);
}

/** One cell's run, the same object until a report about that cell changes it. */
export function useCellRun(store: RunStore, cellName: string): CellRun {
  return useRunValue(store, run => run.cells.get(cellName) ?? IDLE_RUN);
}
