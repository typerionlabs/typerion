import {useSyncExternalStore} from 'react';

import type {NotebookStore} from '#/types/host.ts';

/** @sideEffect Subscribes to creation availability when the store supplies it. */
export function useCreationRefusal(store: NotebookStore): string | undefined {
  return useSyncExternalStore(
    onChange => {
      if (store.readCreationRefusal === undefined) {
        return unsubscribeNothing;
      }
      return store.subscribe(onChange);
    },
    () => store.readCreationRefusal?.(),
    () => undefined
  );
}

function unsubscribeNothing(): void {}
