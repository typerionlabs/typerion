import {useState} from 'react';

import type {NotebookOpening, NotebookStore} from '#/types/host.ts';
import type {ArticleText} from '#/types/reader.ts';

/*
 * Constants.
 */

/**
 * Notebooks this page just started, whose first cell takes focus once. The saved reader identifies the
 * store across creation-only wrappers while keeping different owners' readers separate.
 */
const freshNotebooks = new WeakMap<
  NotebookStore['readSaved'],
  Map<string, {readonly opening: NotebookOpening; readonly text: ArticleText | undefined}>
>();

/*
 * Hooks.
 */

/**
 * Whether this page just started the notebook, read once for an editor, so each opening React makes in
 * development sees the same answer.
 */
export function useIsFreshNotebook(store: NotebookStore, id: string): boolean {
  const [isFresh] = useState(() => freshNotebooks.get(store.readSaved)?.has(id) === true);
  return isFresh;
}

/*
 * Helpers.
 */

/** @sideEffect Writes this page's memory of fresh notebooks. */
export function markFreshNotebook(
  store: NotebookStore,
  opening: NotebookOpening,
  text: ArticleText | undefined
): void {
  const openings = freshNotebooks.get(store.readSaved) ?? new Map();
  openings.set(opening.id, {opening, text});
  freshNotebooks.set(store.readSaved, openings);
}

/** The exact text and version just admitted by this store, before its first editor opens. */
export function readFreshNotebookOpening(
  store: Pick<NotebookStore, 'readSaved'>,
  id: string
): NotebookOpening | undefined {
  return freshNotebooks.get(store.readSaved)?.get(id)?.opening;
}

/** Prose and grid preparation already completed for this notebook's first editor. */
export function readFreshNotebookText(store: NotebookStore, id: string): ArticleText | undefined {
  return freshNotebooks.get(store.readSaved)?.get(id)?.text;
}

/** @sideEffect Writes this page's memory of fresh notebooks. */
export function forgetFreshNotebook(store: NotebookStore, id: string): void {
  freshNotebooks.get(store.readSaved)?.delete(id);
}
