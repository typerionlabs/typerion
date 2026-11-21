import {useState} from 'react';

import type {NotebookStore} from '#/types/host.ts';

/*
 * Constants.
 */

/**
 * Notebooks this page just started, by their store, whose first cell takes the focus once as their
 * editor opens, so typing starts at once. A notebook opened or followed is never in it.
 */
const freshNotebooks = new WeakMap<NotebookStore, Set<string>>();

/*
 * Hooks.
 */

/**
 * Whether this page just started the notebook, read once for an editor, so each opening React makes in
 * development sees the same answer.
 */
export function useIsFreshNotebook(store: NotebookStore, id: string): boolean {
  const [isFresh] = useState(() => freshNotebooks.get(store)?.has(id) === true);
  return isFresh;
}

/*
 * Helpers.
 */

/** @sideEffect Writes this page's memory of fresh notebooks. */
export function markFreshNotebook(store: NotebookStore, id: string): void {
  const ids = freshNotebooks.get(store) ?? new Set<string>();
  ids.add(id);
  freshNotebooks.set(store, ids);
}

/** @sideEffect Writes this page's memory of fresh notebooks. */
export function forgetFreshNotebook(store: NotebookStore, id: string): void {
  freshNotebooks.get(store)?.delete(id);
}
