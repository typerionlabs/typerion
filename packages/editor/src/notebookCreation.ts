import type {Notebook} from '@typerionlabs/format';
import {useLayoutEffect, useRef, useState} from 'react';

import {markFreshNotebook} from '#/lib/freshNotebooks.ts';
import {computeNewNotebook, readLastCellLanguage} from '#/newNotebook.ts';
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
  const [error, setError] = useState<string | undefined>(undefined);
  const [, setAdmissionCheck] = useState(0);
  const [owner, setOwner] = useState(() => ({host, store: host.store, pathname}));
  const currentOwner = useRef<typeof owner | undefined>(undefined);
  const starting = useRef(false);
  if (owner.host !== host || owner.store !== host.store || owner.pathname !== pathname) {
    setOwner({host, store: host.store, pathname});
    setError(undefined);
  }
  useLayoutEffect(() => {
    currentOwner.current = owner;
    starting.current = false;
    return () => {
      currentOwner.current = undefined;
    };
  }, [owner]);
  /** Resolves to the failure it showed, if any. */
  const start = async (): Promise<string | undefined> => {
    if (starting.current) {
      return undefined;
    }
    setError(undefined);
    try {
      const currentRefusal = owner.store.readCreationRefusal?.();
      if (currentRefusal !== undefined) {
        setAdmissionCheck(value => value + 1);
        return undefined;
      }
      starting.current = true;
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
        owner.host.navigate(owner.host.paths.edit(id));
      }
      return undefined;
    } catch (caught) {
      if (currentOwner.current !== owner) {
        return undefined;
      }
      starting.current = false;
      const failure = caught instanceof Error ? caught.message : String(caught);
      setError(failure);
      return failure;
    }
  };
  return {error, start};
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
  const language = notebook.cells[0]?.language;
  if (language !== 'md' && language !== 'data') {
    return undefined;
  }
  // Text and grid renderers belong to the editor's lazy boundary, not the reader's bundle.
  const {prepareArticleText} = await import('#/readerPreparation.ts');
  const [text] = await Promise.all([
    prepareArticleText({
      cells: notebook.cells.map(cell => ({id: cell.name, cell})),
      references: notebook.references
    }),
    language === 'data' ? import('#/DataCellBody.tsx').then(module => module.loadDataGrid()) : undefined
  ]);
  return text;
}
