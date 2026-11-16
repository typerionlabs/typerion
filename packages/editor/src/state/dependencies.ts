import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {DependencyCheck} from '#/dependencyRows.ts';
import {notebookClosed, notebookOpened} from '#/state/cells.ts';

/*
 * Types.
 */

type DependencyState = {readonly checked: DependencyCheck | undefined};

/*
 * Constants.
 */

const initialState: DependencyState = {checked: undefined};

export const dependenciesSlice = createSlice({
  name: 'dependencies',
  initialState,
  reducers: {
    dependenciesChecked: (_state, action: PayloadAction<DependencyCheck | undefined>) => ({
      checked: action.payload
    })
  },
  extraReducers: builder => {
    builder.addCase(notebookOpened, () => initialState);
    builder.addCase(notebookClosed, () => initialState);
  },
  selectors: {selectDependencies: state => state.checked}
});

export const {dependenciesChecked} = dependenciesSlice.actions;
export const {selectDependencies} = dependenciesSlice.selectors;
