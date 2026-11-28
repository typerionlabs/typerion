/*
 * The runtime's reports, kept outside React and outside Redux, since the runtime is its own engine. Each
 * cell reads only its own run, so a clock's tick that reruns one cell draws that cell alone.
 */

import type {RuntimeMessage} from '@typerionlabs/runtime';
import {useSyncExternalStore} from 'react';

import {applyRuntimeMessage, IDLE_RUN, NO_RUN, readCellTurn, retainRunSources} from '#/runStates.ts';
import type {CellRun, CellTurn, NotebookRun} from '#/runStates.ts';

/*
 * Types.
 */

/** A host generation accompanies a report without changing the runtime wire. */
export type RuntimeReport = {
  readonly message: RuntimeMessage;
  readonly runtimeKey: number;
};

export type RunStore = {
  /** @sideEffect Replaces the run, and tells every reader when it changed. */
  readonly update: (change: (run: NotebookRun) => NotebookRun) => void;
  readonly read: () => NotebookRun;
  readonly subscribe: (onChange: () => void) => () => void;
  /** @sideEffect Applies one real report and its ownership before notifying presentation. */
  readonly receive: (
    message: RuntimeMessage,
    runtimeKey: number,
    retainedRunIds: ReadonlySet<number>
  ) => void;
  /** @sideEffect Subscribes presentation to real reports after their state update. */
  readonly subscribeRuntimeMessages: (onReport: (report: RuntimeReport) => void) => () => void;
};

/*
 * Hooks.
 */

/** What `read` picks from the run, which re-renders its reader only when it changes. */
export function useRunValue<Value>(store: RunStore, read: (run: NotebookRun) => Value): Value {
  const readValue = (): Value => read(store.read());
  return useSyncExternalStore(store.subscribe, readValue, readValue);
}

/** Follows a cell's request or execution turn. */
export function useCellTurn(store: RunStore, cellName: string): CellTurn {
  return useRunValue(store, run => readCellTurn(run, cellName));
}

/** One cell's run, the same object until a report about that cell changes it. */
export function useCellRun(store: RunStore, cellName: string): CellRun {
  return useRunValue(store, run => run.cells.get(cellName) ?? IDLE_RUN);
}

/*
 * Helpers.
 */

/** A store of `initial`, such as what a recorded reader shows before its runtime exists. */
export function createRunStore(initial: NotebookRun = NO_RUN): RunStore {
  const state = {run: initial};
  const listeners = new Set<() => void>();
  const reportListeners = new Set<(report: RuntimeReport) => void>();
  const update: RunStore['update'] = change => {
    const next = change(state.run);
    if (next === state.run) {
      return;
    }
    state.run = next;
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    update,
    read: () => state.run,
    subscribe: onChange => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    receive: (message, runtimeKey, retainedRunIds) => {
      update(current => retainRunSources(applyRuntimeMessage(current, message), retainedRunIds));
      if (reportListeners.size === 0) {
        return;
      }
      const report = {message, runtimeKey};
      for (const listener of reportListeners) {
        listener(report);
      }
    },
    subscribeRuntimeMessages: onReport => {
      reportListeners.add(onReport);
      return () => reportListeners.delete(onReport);
    }
  };
}
