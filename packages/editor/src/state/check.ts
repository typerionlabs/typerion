/*
 * The newest check's word on the notebook as a whole, which the notebook's status line says.
 */

import {createSlice} from '@reduxjs/toolkit';

import {checkLanded, notebookClosed, notebookOpened} from '#/state/cells.ts';
import type {CheckSummary} from '#/state/cells.ts';

/*
 * Types.
 */

/**
 * A check under way keeps the summary it replaces, which stays the word for screen readers until the
 * new one lands. The notebook's first check, which also loads the type checker, has none.
 */
export type CheckState =
  | {readonly kind: 'checking'; readonly previous: CheckSummary | undefined}
  | CheckSummary;

/*
 * Constants.
 */

const FIRST_CHECK: CheckState = {kind: 'checking', previous: undefined};

/*
 * Slice.
 */

export const checkSlice = createSlice({
  name: 'check',
  initialState: FIRST_CHECK as CheckState,
  reducers: {
    /** A check started on inputs the last one didn't read, so its count no longer holds. */
    checkStarted: state => (state.kind === 'checking' ? state : {kind: 'checking', previous: state})
  },
  extraReducers: builder => {
    builder.addCase(notebookOpened, () => FIRST_CHECK);
    builder.addCase(notebookClosed, () => FIRST_CHECK);
    builder.addCase(checkLanded, (_state, action) => action.payload.summary);
  },
  selectors: {
    selectCheck: state => state
  }
});

export const {checkStarted} = checkSlice.actions;

/*
 * Selectors.
 */

export const {selectCheck} = checkSlice.selectors;
