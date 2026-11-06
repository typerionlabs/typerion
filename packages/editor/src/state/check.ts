/*
 * The newest check's word on the notebook as a whole, which the notebook's status line says.
 */

import {createSlice} from '@reduxjs/toolkit';

import {checkLanded, notebookClosed, notebookOpened} from '#/state/cells.ts';
import type {CheckSummary} from '#/state/cells.ts';

/*
 * Types.
 */

export type CheckState = {readonly kind: 'checking'} | CheckSummary;

/*
 * Constants.
 */

const CHECKING: CheckState = {kind: 'checking'};

export const checkSlice = createSlice({
  name: 'check',
  initialState: CHECKING as CheckState,
  reducers: {},
  extraReducers: builder => {
    builder.addCase(notebookOpened, () => CHECKING);
    builder.addCase(notebookClosed, () => CHECKING);
    builder.addCase(checkLanded, (_state, action) => action.payload.summary);
  },
  selectors: {
    selectCheck: state => state
  }
});

export const {selectCheck} = checkSlice.selectors;
