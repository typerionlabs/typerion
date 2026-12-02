import {useLayoutEffect} from 'react';

import {useDraftCellsSnapshot} from '#/lib/draftCells.ts';
import {writeDraftPresentation} from '#/lib/draftPresentation.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

export type DraftHeading = {readonly title: string; readonly summary: string};

/*
 * Hooks.
 */

/** @sideEffect Keeps this tab's heading for reloads and return visits while fresh data opens. */
export function useDraftHeadingSnapshot(
  store: NotebookStore,
  notebookId: string,
  {title, summary}: DraftHeading
): void {
  const key = computeDraftHeadingKey(store, notebookId);
  useDraftCellsSnapshot(key);
  useLayoutEffect(() => {
    if (key === undefined) {
      return;
    }
    const value = JSON.stringify({title, summary});
    writeDraftPresentation(key, value);
  }, [key, title, summary]);
}

/*
 * Helpers.
 */

export function computeDraftHeadingKey(store: NotebookStore, notebookId: string): string | undefined {
  if (store.draftSnapshotKey === undefined) {
    return undefined;
  }
  return `typerion:draft-heading:${JSON.stringify([store.draftSnapshotKey, notebookId])}`;
}

/** @sideEffect Reads an optional per-tab heading without trusting its stored shape. */
export function readDraftHeading(
  key: string | undefined,
  checkHeading: typeof isDraftHeading = isDraftHeading
): DraftHeading | undefined {
  if (key === undefined || typeof sessionStorage === 'undefined') {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return checkHeading(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Supplies the same shape guard to the inline reader before the module is available. */
export function computeDraftHeadingReaderScript(): string {
  return `(key => (${readDraftHeading.toString()})(key, ${isDraftHeading.toString()}))`;
}

function isDraftHeading(value: unknown): value is DraftHeading {
  return (
    typeof value === 'object' &&
    value !== null &&
    'title' in value &&
    typeof value.title === 'string' &&
    'summary' in value &&
    typeof value.summary === 'string'
  );
}
