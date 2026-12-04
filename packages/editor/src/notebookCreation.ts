import type {Notebook} from '@typerionlabs/format';
import {isDataCell, isTextCell} from '@typerionlabs/format/languages';
import {useId, useLayoutEffect, useRef, useState} from 'react';

import {markFreshNotebook} from '#/lib/freshNotebooks.ts';
import {computeNewNotebook, readLastCellLanguage} from '#/newNotebook.ts';
import {useAppSelector, useAppStore} from '#/state/app.ts';
import {
  notebookCreationEnded,
  notebookCreationStarted,
  notebookCreationTargeted,
  selectNotebookCreation
} from '#/state/chrome.ts';
import type {EditorHost} from '#/types/host.ts';
import type {ArticleText} from '#/types/reader.ts';
import type {ListProblem} from '#/types/sidebar.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Styles.
 */

export const creationProblem = css({
  fontSize: 'hint',
  color: 'danger',
  '&[data-placement=pageRow]': {flexBasis: 'fill'}
});

/*
 * Hooks.
 */

/** @sideEffect Creates in the owning store and navigates only while its route stays current. */
export function useNotebookCreation(host: EditorHost) {
  const pathname = host.usePathname();
  const appStore = useAppStore();
  const creation = useAppSelector(selectNotebookCreation);
  const creationId = useId();
  const sequence = useRef(0);
  const request = useRef<{readonly id: string; targetPath: string | undefined} | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [, setAdmissionCheck] = useState(0);
  const [owner, setOwner] = useState(() => ({host, store: host.store, pathname}));
  const currentOwner = useRef<typeof owner | undefined>(undefined);
  if (owner.host !== host || owner.store !== host.store || owner.pathname !== pathname) {
    setOwner({host, store: host.store, pathname});
    setError(undefined);
  }
  useLayoutEffect(() => {
    currentOwner.current = owner;
    const pending = request.current;
    if (pending !== undefined && pending.targetPath !== owner.pathname) {
      appStore.dispatch(notebookCreationEnded(pending.id));
      request.current = undefined;
    }
    return () => {
      currentOwner.current = undefined;
      const active = request.current;
      if (active !== undefined && active.targetPath === undefined) {
        appStore.dispatch(notebookCreationEnded(active.id));
      }
    };
  }, [owner, appStore]);
  /** Resolves to the failure it showed, if any. */
  const start = async (event: {readonly detail: number}): Promise<string | undefined> => {
    if (event.detail > 1 || appStore.getState().chrome.notebookCreation !== undefined) {
      return undefined;
    }
    setError(undefined);
    const requestId = `${creationId}:${++sequence.current}`;
    try {
      const currentRefusal = owner.store.readCreationRefusal?.();
      if (currentRefusal !== undefined) {
        setAdmissionCheck(value => value + 1);
        return undefined;
      }
      request.current = {id: requestId, targetPath: undefined};
      appStore.dispatch(notebookCreationStarted({requestId, sourcePath: owner.pathname}));
      const notebook = computeNewNotebook(readLastCellLanguage());
      // Keep editor-only parsers and renderers out of the reader's first-load bundle.
      const [{id, version}, {writeNotebookFile}, preparedText] = await Promise.all([
        owner.store.create(notebook, {creation: 'new'}),
        import('@typerionlabs/format'),
        prepareNewNotebook(notebook)
      ]);
      if (currentOwner.current === owner) {
        const text = writeNotebookFile(notebook);
        markFreshNotebook(
          owner.store,
          {id, version, text, savedText: text, conflict: undefined, journals: []},
          preparedText
        );
        const targetPath = owner.host.paths.edit(id);
        request.current = {id: requestId, targetPath};
        appStore.dispatch(notebookCreationTargeted({requestId, targetPath, targetId: id}));
        owner.host.navigate(targetPath);
      }
      return undefined;
    } catch (caught) {
      if (currentOwner.current !== owner) {
        return undefined;
      }
      appStore.dispatch(notebookCreationEnded(requestId));
      request.current = undefined;
      const failure = caught instanceof Error ? caught.message : String(caught);
      setError(failure);
      return failure;
    }
  };
  return {error, start, isStarting: creation !== undefined};
}

/*
 * Helpers.
 */

/** Points New notebook at whichever sentence says why it failed or can't start. */
export function computeCreationDescriptionId({
  refusal,
  error,
  shownBelow,
  problemId,
  creationProblemId
}: {
  refusal: string | undefined;
  error: string | undefined;
  shownBelow: ListProblem | undefined;
  problemId: string;
  creationProblemId: string;
}): string | undefined {
  if (refusal !== undefined) {
    return creationProblemId;
  }
  if (shownBelow !== undefined) {
    return shownBelow.id;
  }
  if (error !== undefined) {
    return problemId;
  }
  return undefined;
}

/** @sideEffect Loads renderers only for the new notebook's chosen language. */
async function prepareNewNotebook(notebook: Notebook): Promise<ArticleText | undefined> {
  const cell = notebook.cells[0];
  if (!isTextCell(cell) && !isDataCell(cell)) {
    return undefined;
  }
  // Text and grid renderers belong to the editor's lazy boundary, not the reader's bundle.
  const {prepareArticleText} = await import('#/readerPreparation.ts');
  const [text] = await Promise.all([
    prepareArticleText({
      cells: notebook.cells.map(cell => ({id: cell.name, cell})),
      references: notebook.references
    }),
    isDataCell(cell) ? import('#/DataCellBody.tsx').then(module => module.loadDataGrid()) : undefined
  ]);
  return text;
}
