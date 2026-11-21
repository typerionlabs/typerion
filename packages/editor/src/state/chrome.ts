import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';

/*
 * Constants.
 */

const initialState: {
  sidebar: 'open' | 'closed';
  mode: 'column' | 'drawer';
  isDrawerOpen: boolean;
  hasDrawer: boolean;
  isSettingsOpen: boolean;
  hasOpenedSettings: boolean;
} = {
  sidebar: 'closed',
  mode: 'column',
  isDrawerOpen: false,
  hasDrawer: false,
  isSettingsOpen: false,
  hasOpenedSettings: false
};

/*
 * Slice.
 */

export const chromeSlice = createSlice({
  name: 'chrome',
  initialState,
  reducers: {
    shellConnected: (
      state,
      action: PayloadAction<{sidebar: 'open' | 'closed'; mode: 'column' | 'drawer'}>
    ) => {
      state.sidebar = action.payload.sidebar;
      state.mode = action.payload.mode;
      state.hasDrawer ||= state.mode === 'drawer';
    },
    sidebarToggled: state => {
      state.sidebar = state.sidebar === 'open' ? 'closed' : 'open';
    },
    drawerOpened: state => {
      state.hasDrawer = true;
      state.isDrawerOpen = true;
    },
    drawerClosed: state => {
      state.isDrawerOpen = false;
    },
    settingsOpened: state => {
      state.isSettingsOpen = true;
      state.hasOpenedSettings = true;
    },
    settingsClosed: state => {
      state.isSettingsOpen = false;
    },
    shellViewportChanged: (state, action: PayloadAction<'column' | 'drawer'>) => {
      state.mode = action.payload;
      state.hasDrawer ||= state.mode === 'drawer';
      if (state.mode === 'column') {
        state.isDrawerOpen = false;
      }
    }
  },
  selectors: {
    selectIsSidebarShown: state => state.mode === 'column' && state.sidebar === 'open',
    selectIsDrawerOpen: state => state.isDrawerOpen,
    selectHasDrawer: state => state.hasDrawer,
    selectShellMode: state => state.mode,
    selectIsSettingsOpen: state => state.isSettingsOpen,
    selectHasOpenedSettings: state => state.hasOpenedSettings
  }
});

export const {
  shellConnected,
  sidebarToggled,
  drawerOpened,
  drawerClosed,
  shellViewportChanged,
  settingsOpened,
  settingsClosed
} = chromeSlice.actions;

/*
 * Selectors.
 */

export const {
  selectIsSidebarShown,
  selectIsDrawerOpen,
  selectHasDrawer,
  selectShellMode,
  selectIsSettingsOpen,
  selectHasOpenedSettings
} = chromeSlice.selectors;
