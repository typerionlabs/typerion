import type {RunCell} from '@typerionlabs/runtime';
import {useEffect, useRef} from 'react';

import type {NotebookRun} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Hooks.
 */

/**
 * Tells a recorded page's reader when a recorded result no longer matches the inputs above it. Until a
 * reader moves an input every recorded result is current, so tracking starts with the first move.
 * @returns What the page calls after each reader move.
 * @sideEffect Loads and starts the tracker on the first move, and stops it on unmount.
 */
export function useChangedInputs(
  runs: RunStore,
  cells: readonly RunCell[],
  recorded: NotebookRun | undefined
): (cellName: string) => void {
  const tracking = useRef<{isStarted: boolean; isUnmounted: boolean; stop: (() => void) | undefined}>({
    isStarted: false,
    isUnmounted: false,
    stop: undefined
  });
  useEffect(() => {
    const current = tracking.current;
    current.isUnmounted = false;
    return () => {
      current.isUnmounted = true;
      current.stop?.();
      current.stop = undefined;
      current.isStarted = false;
    };
  }, []);
  return cellName => {
    const current = tracking.current;
    if (recorded === undefined || current.isStarted) {
      return;
    }
    current.isStarted = true;
    // Hide pictures before the dependency parser arrives, then retain only genuinely changed results.
    runs.update(run => ({
      ...run,
      cells: new Map(
        [...run.cells].map(([name, cell]) => [
          name,
          cell.hasRecordedResult && cell.display?.kind === 'figure'
            ? {...cell, outdated: [{name: cellName, kind: 'changed' as const}]}
            : cell
        ])
      )
    }));
    void import('#/readerFreshness.ts').then(async ({trackChangedInputs}) => {
      if (current.isUnmounted) {
        return;
      }
      const stop = await trackChangedInputs(runs, cells, recorded);
      if (current.isUnmounted) {
        stop();
      } else {
        current.stop = stop;
      }
    });
  };
}
