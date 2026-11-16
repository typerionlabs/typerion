import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {DependencyCheck} from '#/dependencyRows.ts';
import {notebookClosed, notebookOpened} from '#/state/cells.ts';
import type {PackageSelection} from '#/types/language.ts';

/*
 * Types.
 */

type DependencyState = {
  readonly checked: DependencyCheck | undefined;
  readonly panel: 'dependencies' | 'host' | undefined;
  readonly choosing: PackageSelection | undefined;
};

/*
 * Constants.
 */

const initialState: DependencyState = {checked: undefined, panel: undefined, choosing: undefined};

export const dependenciesSlice = createSlice({
  name: 'dependencies',
  initialState,
  reducers: {
    dependenciesChecked: (state, action: PayloadAction<DependencyCheck | undefined>) => {
      return {...state, checked: action.payload};
    },
    draftPanelChanged: (state, action: PayloadAction<DependencyState['panel']>) => {
      state.panel = action.payload;
      state.choosing = undefined;
    },
    packageVersionChosen: (state, action: PayloadAction<PackageSelection | undefined>) => {
      state.choosing = action.payload;
      if (action.payload !== undefined) {
        state.panel = 'dependencies';
      }
    }
  },
  extraReducers: builder => {
    builder.addCase(notebookOpened, () => initialState);
    builder.addCase(notebookClosed, () => initialState);
  },
  selectors: {
    selectDependencies: state => state.checked,
    selectDraftPanel: state => state.panel,
    selectPackageChoice: state => state.choosing
  }
});

export const {dependenciesChecked, draftPanelChanged, packageVersionChosen} = dependenciesSlice.actions;
export const {selectDependencies, selectDraftPanel, selectPackageChoice} = dependenciesSlice.selectors;
