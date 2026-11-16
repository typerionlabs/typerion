import {useEffect, useRef, useState} from 'react';

import {createRunningRecord} from '#/runningRecord.ts';
import type {RunningRecord} from '#/runningRecord.ts';
import {holdUnfinishedCells} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

export type RunningSession = {
  readonly runs: RunStore;
  readonly prepareRun: (choice: 'automatic' | 'every cell' | readonly string[]) => Promise<void>;
  readonly readFrozenCells: () => ReadonlySet<string>;
  readonly holdLostCells: (names: readonly string[]) => void;
};

type RecordOpening = {
  readonly record: RunningRecord;
  readonly ready: Promise<void>;
  readonly frozen: Set<string>;
};

/**
 * Waits for the previous visit's record before admitting automatic work. Runtime reports, including
 * reactive runs, own the running stamps rather than queued requests.
 * @sideEffect Owns the running record, runtime subscription and departure listener.
 */
export function useRunningRecord(initialRun?: NotebookRun): RunningSession {
  const [runs] = useState(() => createRunStore(initialRun));
  const opening = useRef<RecordOpening | undefined>(undefined);
  useEffect(() => {
    const record = createRunningRecord(window.location.pathname, readStorage(), navigator.locks);
    const previous = opening.current;
    const frozen = previous?.frozen ?? new Set<string>();
    const lifetime = {isOpen: true};
    const ready = Promise.all([previous?.ready, record.takeFrozenCells()]).then(([, names]) => {
      for (const name of names) {
        frozen.add(name);
      }
      if (lifetime.isOpen) {
        runs.update(run => holdUnfinishedCells(run, [...frozen]));
      }
    });
    opening.current = {record, ready, frozen};
    const unsubscribe = runs.subscribeRuntimeMessages(({message}) => {
      if (message.type === 'cell-started') {
        record.forget([message.name]);
        frozen.delete(message.name);
        record.start(message.name);
      } else if (message.type === 'cell-finished' || message.type === 'cell-failed') {
        record.end(message.name);
      }
    });
    window.addEventListener('pagehide', record.leave);
    return () => {
      lifetime.isOpen = false;
      unsubscribe();
      window.removeEventListener('pagehide', record.leave);
      record.leave();
    };
  }, [runs]);
  return {
    runs,
    prepareRun: async choice => {
      const current = opening.current;
      if (current === undefined) {
        return;
      }
      await current.ready;
      if (choice === 'automatic') {
        return;
      }
      const names = choice === 'every cell' ? [...current.frozen] : choice;
      current.record.forget(names);
      for (const name of names) {
        current.frozen.delete(name);
      }
    },
    holdLostCells: names => {
      const current = opening.current;
      if (current === undefined) {
        return;
      }
      current.record.hold(names);
      for (const name of names) {
        current.record.end(name);
        current.frozen.add(name);
      }
      runs.update(run => holdUnfinishedCells(run, names, 'frame-lost'));
    },
    readFrozenCells: () => opening.current?.frozen ?? new Set()
  };
}

/*
 * Helpers.
 */

function readStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
