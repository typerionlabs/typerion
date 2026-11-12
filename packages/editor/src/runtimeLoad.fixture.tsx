import type {RuntimeLoad} from '@typerionlabs/runtime';
import {useState} from 'react';
import type {ReactNode} from 'react';

import {applyRuntimeLoad} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import {RuntimeLoadProvider} from '#/runtimeLoadContext.tsx';

/** A runtime that has said it's ready, around a cell drawn on its own. */
export function ReadyRuntime({children}: {children: ReactNode}) {
  return <RuntimeAt load="ready">{children}</RuntimeAt>;
}

/** A runtime held at `load`, around a cell drawn on its own. */
export function RuntimeAt({load, children}: {load: RuntimeLoad; children: ReactNode}) {
  const [runs] = useState(() => {
    const store = createRunStore();
    store.update(run => applyRuntimeLoad(run, load));
    return store;
  });
  return <RuntimeLoadProvider runs={runs}>{children}</RuntimeLoadProvider>;
}
