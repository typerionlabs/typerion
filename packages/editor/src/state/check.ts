/*
 * The newest check's word on the notebook as a whole. Its build, which holds functions' JavaScript,
 * stays with the view that runs it.
 */

import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import {notebookOpened} from '#/state/cells.ts';

/*
 * Types.
 */

type CheckState =
  | {readonly kind: 'checking'}
  | {readonly kind: 'checked'; readonly errorCount: number; readonly notebookProblem: string | undefined}
  | {readonly kind: 'crashed'; readonly message: string};

/*
 * Constants.
 */

const CHECKING: CheckState = {kind: 'checking'};

export const checkSlice = createSlice({
  name: 'check',
  initialState: CHECKING as CheckState,
  reducers: {
    checkSettled: (_state, action: PayloadAction<CheckState>) => action.payload
  },
  extraReducers: builder => {
    builder.addCase(notebookOpened, () => CHECKING);
  },
  selectors: {
    selectCheck: state => state
  }
});

export const {checkSettled} = checkSlice.actions;

export const {selectCheck} = checkSlice.selectors;
