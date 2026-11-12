import type {RuntimeLoad} from '@typerionlabs/runtime';
import {createContext, useContext} from 'react';
import type {ReactNode} from 'react';

import {useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Constants.
 */

const RuntimeLoadContext = createContext<RuntimeLoad | undefined>(undefined);

/*
 * Components.
 */

/** Gives the controls inside it the notebook's runtime load state, for those that wait on it. */
export function RuntimeLoadProvider({runs, children}: {runs: RunStore; children: ReactNode}) {
  const load = useRunValue(runs, run => run.load);
  return <RuntimeLoadContext value={load}>{children}</RuntimeLoadContext>;
}

/*
 * Helpers.
 */

/**
 * The notebook's runtime load state.
 * @throws When no `RuntimeLoadProvider` is around the caller.
 */
export function useRuntimeLoad(): RuntimeLoad {
  const load = useContext(RuntimeLoadContext);
  if (load === undefined) {
    throw new Error(
      'A Run button needs a RuntimeLoadProvider around it, to know whether the runtime is ready.'
    );
  }
  return load;
}
