import {combineSlices, configureStore} from '@reduxjs/toolkit';
import {useDispatch, useSelector} from 'react-redux';

import {cellsSlice} from '#/state/cells.ts';
import {checkSlice} from '#/state/check.ts';
import {draftSlice} from '#/state/draft.ts';

/*
 * Constants.
 */

const rootReducer = combineSlices(cellsSlice, checkSlice, draftSlice);

/*
 * Inferred types.
 */

export type EditorState = ReturnType<typeof rootReducer>;

export type EditorDispatch = ReturnType<typeof createEditorStore>['dispatch'];

/**
 * One store per page in the browser and per request on the server, so no two readers ever share one.
 */
export function createEditorStore() {
  return configureStore({reducer: rootReducer});
}

/*
 * Helpers.
 */

export const useEditorDispatch = useDispatch.withTypes<EditorDispatch>();

export const useEditorSelector = useSelector.withTypes<EditorState>();
