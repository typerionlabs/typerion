/*
 * Where each open draft's saves stand, by the editor session that keeps it. The save queue itself runs
 * outside, as `createDraftSaver`, and reports each change of state here.
 */

import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {SaveState} from '#/draftSaver.ts';

/*
 * Slice.
 */

export const draftSlice = createSlice({
  name: 'draft',
  initialState: {saveStates: {} as Record<string, SaveState>},
  reducers: {
    saveStateChanged: (
      state,
      action: PayloadAction<{readonly session: string; readonly state: SaveState}>
    ) => {
      state.saveStates[action.payload.session] = action.payload.state;
    },
    sessionClosed: (state, action: PayloadAction<string>) => {
      delete state.saveStates[action.payload];
    }
  },
  selectors: {
    /** `undefined` until the session's saver has reported, when the opening says where it stands. */
    selectSaveState: (state, session: string): SaveState | undefined => state.saveStates[session]
  }
});

export const {saveStateChanged, sessionClosed} = draftSlice.actions;

/*
 * Selectors.
 */

export const {selectSaveState} = draftSlice.selectors;
