import type {WithSlice} from '@reduxjs/toolkit';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {createAppStore} from '#/state/app.ts';
import type {AppState, AppStore} from '#/state/app.ts';
import {cellsSlice} from '#/state/cells.ts';
import {checkSlice} from '#/state/check.ts';
import {dependenciesSlice} from '#/state/dependencies.ts';
import {draftSlice} from '#/state/draft.ts';
import {notebookSlice} from '#/state/notebook.ts';
import {textSlice} from '#/state/text.ts';

/*
 * Types.
 */

export type EditorState = AppState &
  WithSlice<typeof cellsSlice> &
  WithSlice<typeof checkSlice> &
  WithSlice<typeof dependenciesSlice> &
  WithSlice<typeof draftSlice> &
  WithSlice<typeof notebookSlice> &
  WithSlice<typeof textSlice>;

export type EditorStore = Omit<AppStore, 'getState'> & {getState(): EditorState};
export type EditorDispatch = EditorStore['dispatch'];

/*
 * Store.
 */

/** Adds author state to this page's store without dispatching during a React render. */
export function injectEditorStore(store: AppStore): EditorStore {
  const reducer = store.reducer
    .inject(cellsSlice)
    .inject(checkSlice)
    .inject(dependenciesSlice)
    .inject(draftSlice)
    .inject(notebookSlice)
    .inject(textSlice);
  // RTK supplies real slice defaults before the first action, including on the server.
  // Its snapshots are cached by state identity. Dispatch and subscriptions remain the app store's.
  const selectState = reducer.selector(state => state);
  return {...store, getState: () => selectState(store.getState())};
}

/** A standalone, fully initialized author store for consumers without an app provider. */
export function createEditorStore(): EditorStore {
  const store = injectEditorStore(createAppStore());
  store.dispatch({type: 'editor/initialized'});
  return store;
}

/*
 * Hooks.
 */

export const useEditorDispatch = useDispatch.withTypes<EditorDispatch>();

export const useEditorSelector = useSelector.withTypes<EditorState>();

export const useEditorStore = useStore.withTypes<EditorStore>();
