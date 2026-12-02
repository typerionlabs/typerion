import type {NotebookGroup, NotebookListFailure, NotebookSummary} from '#/types/host.ts';

/*
 * Constants.
 */

/** The prefix of every notebook list's query, which anything reading a listed notebook filters by. */
export const NOTEBOOKS_QUERY_KEY = ['notebooks'] as const;

/*
 * Helpers.
 */

/** A failed attempt stays marked while it retries, and clears only after a successful read. */
export function computeNotebookListFailure(
  group: Pick<NotebookGroup, 'listFailure'>,
  query: {readonly error: Error | null; readonly failureReason: Error | null}
): NotebookListFailure | undefined {
  const error = query.error ?? query.failureReason;
  return error === null ? undefined : group.listFailure?.(error);
}

/** Keeps other rows still while new notebooks and an edited open notebook move to the top. */
export function computeNotebookList(
  previous: readonly NotebookSummary[] | undefined,
  next: readonly NotebookSummary[],
  currentId: string | undefined
): readonly NotebookSummary[] {
  const newestFirst = next.toSorted((left, right) => right.editedAt - left.editedAt);
  if (previous === undefined) {
    return newestFirst;
  }
  const byId = new Map(next.map(notebook => [notebook.id, notebook]));
  const previousById = new Map(previous.map(notebook => [notebook.id, notebook]));
  const promoted = newestFirst.filter(notebook => {
    const before = previousById.get(notebook.id);
    return before === undefined || (notebook.id === currentId && notebook.editedAt > before.editedAt);
  });
  const promotedIds = new Set(promoted.map(notebook => notebook.id));
  return [
    ...promoted,
    ...previous.flatMap(notebook => {
      const updated = byId.get(notebook.id);
      return updated === undefined || promotedIds.has(notebook.id) ? [] : [updated];
    })
  ];
}

/** Narrows an owner-bound cache envelope before its notebook summaries are checked. */
export function isOwnedNotebookListCache(
  value: unknown,
  ownerKey: string
): value is {readonly entries: readonly unknown[]} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ownerKey' in value &&
    value.ownerKey === ownerKey &&
    'entries' in value &&
    Array.isArray(value.entries)
  );
}
/**
 * Self-contained so inline painters share the same revocation lifecycle.
 * @sideEffect Listens to storage and page restoration.
 */
export function watchSnapshotAccess(root: HTMLElement, check: () => boolean, clear: () => void): void {
  const refresh = () => {
    if (!root.isConnected) {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
      return;
    }
    if (!check()) {
      clear();
    }
  };
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
}
