import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {DependencyCheck, PackageUsers} from '#/dependencyRows.ts';
import type {InstalledCranPackages} from '#/lib/cranPins.ts';
import {notebookClosed, notebookOpened} from '#/state/cells.ts';
import type {PackageSelection} from '#/types/language.ts';

/*
 * Types.
 */

type DependencyState = {
  readonly checked: DependencyCheck | undefined;
  readonly panel: 'dependencies' | 'host' | undefined;
  readonly choosing: PackageSelection | undefined;
  /** The panel to show again once the page reopens on a version it saved itself. */
  readonly heldPanel: DependencyState['panel'];
  readonly cranUsers: PackageUsers;
};

/*
 * Constants.
 */

const initialState: DependencyState = {
  checked: undefined,
  panel: undefined,
  choosing: undefined,
  heldPanel: undefined,
  cranUsers: {}
};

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
    /** The page is about to reopen on a version it saves, so the open panel stays open through it. */
    panelHeldForReopen: state => {
      state.heldPanel = state.panel;
    },
    /** The reopen didn't happen, so the next opening starts with no panel. */
    panelHoldDropped: state => {
      state.heldPanel = undefined;
    },
    /** An R run installed packages, each with what it needs, which names who needs a resolved one. */
    cranNeedsHeard: (state, action: PayloadAction<InstalledCranPackages>) => {
      for (const [name, {needs}] of Object.entries(action.payload)) {
        for (const needed of needs ?? []) {
          state.cranUsers[needed] = [...new Set([...(state.cranUsers[needed] ?? []), name])].toSorted();
        }
      }
    },
    packageVersionChosen: (state, action: PayloadAction<PackageSelection | undefined>) => {
      state.choosing = action.payload;
      if (action.payload !== undefined) {
        state.panel = 'dependencies';
      }
    }
  },
  extraReducers: builder => {
    builder.addCase(notebookOpened, state => ({...initialState, panel: state.heldPanel}));
    builder.addCase(notebookClosed, state => ({...initialState, heldPanel: state.heldPanel}));
  },
  selectors: {
    selectDependencies: state => state.checked,
    selectDraftPanel: state => state.panel,
    selectPackageChoice: state => state.choosing,
    selectCranUsers: state => state.cranUsers
  }
});

export const {
  cranNeedsHeard,
  dependenciesChecked,
  draftPanelChanged,
  panelHeldForReopen,
  panelHoldDropped,
  packageVersionChosen
} = dependenciesSlice.actions;
export const {selectCranUsers, selectDependencies, selectDraftPanel, selectPackageChoice} =
  dependenciesSlice.selectors;
