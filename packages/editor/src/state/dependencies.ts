import {createSelector, createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

import type {DependencyCheck, PackageUsers} from '#/dependencyRows.ts';
import type {CranPackageNeeds} from '#/lib/cranPins.ts';
import {checkLanded, notebookClosed, notebookOpened} from '#/state/cells.ts';
import {checkStarted, selectCheck} from '#/state/check.ts';
import {notebookLaidOut} from '#/state/notebook.ts';
import type {PackageSelection} from '#/types/language.ts';

/*
 * Types.
 */

type DependencyState = {
  readonly checked: DependencyCheck | undefined;
  /** History stays with its notebook across engine replacements. */
  readonly panel:
    | 'dependencies'
    | 'host'
    | {readonly kind: 'history'; readonly notebookId: string}
    | undefined;
  readonly choosing: PackageSelection | undefined;
  /** The panel to show again once the page reopens this notebook on a version it saved itself. */
  readonly heldPanel:
    | {readonly notebookId: string; readonly panel: NonNullable<DependencyState['panel']>}
    | undefined;
  readonly cranUsers: PackageUsers;
  /** Installed pins must reach their next check before an answer can retire their pending state. */
  readonly versionChecks: Readonly<Record<string, 'preview' | 'scheduled' | 'checking'>>;
};

/*
 * Constants.
 */

const initialState: DependencyState = {
  checked: undefined,
  panel: undefined,
  choosing: undefined,
  heldPanel: undefined,
  cranUsers: {},
  versionChecks: {}
};

/*
 * Slice.
 */

export const dependenciesSlice = createSlice({
  name: 'dependencies',
  initialState,
  reducers: {
    packageVersionCheckStarted: (state, action: PayloadAction<string>) => {
      state.versionChecks[action.payload] = 'preview';
    },
    packageVersionCheckApplied: (state, action: PayloadAction<string>) => {
      state.versionChecks[action.payload] = 'scheduled';
    },
    packageVersionCheckEnded: (state, action: PayloadAction<string>) => {
      delete state.versionChecks[action.payload];
    },
    dependenciesChecked: (state, action: PayloadAction<DependencyCheck | undefined>) => {
      return {...state, checked: action.payload};
    },
    draftPanelChanged: (state, action: PayloadAction<DependencyState['panel']>) => {
      state.panel = action.payload;
      state.choosing = undefined;
    },
    /** The page is about to reopen on a version it saves, so the open panel stays open through it. */
    panelHeldForReopen: (state, action: PayloadAction<string>) => {
      state.heldPanel =
        state.panel === undefined ? undefined : {notebookId: action.payload, panel: state.panel};
    },
    /** The reopen didn't happen, so the next opening starts with no panel. */
    panelHoldDropped: state => {
      state.heldPanel = undefined;
    },
    /** An R run installed packages, each with what it needs, which names who needs a resolved one. */
    cranNeedsHeard: (state, action: PayloadAction<CranPackageNeeds>) => {
      for (const [name, needs] of Object.entries(action.payload)) {
        for (const needed of needs) {
          state.cranUsers[needed] = [...new Set([...(state.cranUsers[needed] ?? []), name])].toSorted();
        }
      }
    },
    /** The author removed these CRAN pins, so no package still needs anything on their behalf. */
    cranPinsRemoved: (state, action: PayloadAction<readonly string[]>) => {
      state.cranUsers = Object.fromEntries(
        Object.entries(state.cranUsers).map(([needed, users]) => [
          needed,
          users.filter(user => !action.payload.includes(user))
        ])
      );
    },
    packageVersionChosen: (state, action: PayloadAction<PackageSelection | undefined>) => {
      state.choosing = action.payload;
      if (action.payload !== undefined) {
        state.panel = 'dependencies';
      }
    }
  },
  extraReducers: builder => {
    builder.addCase(checkStarted, state => {
      for (const [id, phase] of Object.entries(state.versionChecks)) {
        if (phase === 'scheduled') {
          state.versionChecks[id] = 'checking';
        }
      }
    });
    builder.addCase(checkLanded, state => {
      for (const [id, phase] of Object.entries(state.versionChecks)) {
        if (phase === 'checking') {
          delete state.versionChecks[id];
        }
      }
    });
    // A hold is for the notebook that asked, never another opened in its place.
    builder.addCase(notebookLaidOut, (state, action) => {
      if (typeof state.panel === 'object' && state.panel.notebookId !== action.payload.id) {
        state.panel = undefined;
      }
      if (state.heldPanel?.notebookId !== action.payload.id) {
        state.heldPanel = undefined;
      }
    });
    builder.addCase(notebookOpened, state => ({
      ...initialState,
      panel: state.panel === 'host' || typeof state.panel === 'object' ? state.panel : state.heldPanel?.panel
    }));
    builder.addCase(notebookClosed, state => ({
      ...initialState,
      panel: state.panel === 'host' || typeof state.panel === 'object' ? state.panel : undefined,
      heldPanel: state.heldPanel
    }));
  },
  selectors: {
    selectDependencies: state => state.checked,
    selectDraftPanel: state => state.panel,
    selectPackageChoice: state => state.choosing,
    selectCranUsers: state => state.cranUsers,
    selectHasVersionCheck: state => Object.keys(state.versionChecks).length > 0
  }
});

export const {
  cranNeedsHeard,
  cranPinsRemoved,
  dependenciesChecked,
  draftPanelChanged,
  panelHeldForReopen,
  panelHoldDropped,
  packageVersionChosen,
  packageVersionCheckStarted,
  packageVersionCheckApplied,
  packageVersionCheckEnded
} = dependenciesSlice.actions;

/*
 * Selectors.
 */

export const {selectCranUsers, selectDependencies, selectDraftPanel, selectPackageChoice} =
  dependenciesSlice.selectors;

export const selectCheckWithPackageVersions = createSelector(
  [selectCheck, dependenciesSlice.selectors.selectHasVersionCheck],
  (check, hasVersionCheck) =>
    hasVersionCheck && check.kind !== 'checking' ? {kind: 'checking' as const, previous: check} : check
);
