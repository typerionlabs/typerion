import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';
import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';

/*
 * Constants.
 */

const initialState: {
  sidebar: 'open' | 'closed';
  mode: 'column' | 'drawer';
  sidebarWidth: number;
  isSidebarPeeked: boolean;
  isDrawerOpen: boolean;
  hasDrawer: boolean;
  isSettingsOpen: boolean;
  hasOpenedSettings: boolean;
  isShortcutsOpen: boolean;
  hasOpenedShortcuts: boolean;
  settingsSection: string | undefined;
} = {
  sidebar: 'closed',
  mode: 'column',
  sidebarWidth: SIDEBAR_WIDTH.default,
  isSidebarPeeked: false,
  isDrawerOpen: false,
  hasDrawer: false,
  isSettingsOpen: false,
  hasOpenedSettings: false,
  isShortcutsOpen: false,
  hasOpenedShortcuts: false,
  settingsSection: undefined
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
      state.isSidebarPeeked = false;
    },
    sidebarResized: (state, action: PayloadAction<number>) => {
      state.sidebarWidth = action.payload;
    },
    sidebarPeekOpened: state => {
      state.isSidebarPeeked = state.mode === 'column' && state.sidebar === 'closed';
    },
    sidebarPeekClosed: state => {
      state.isSidebarPeeked = false;
    },
    drawerOpened: state => {
      state.hasDrawer = true;
      state.isDrawerOpen = true;
    },
    drawerClosed: state => {
      state.isDrawerOpen = false;
    },
    settingsOpened: (state, action: PayloadAction<string | undefined>) => {
      state.isSettingsOpen = true;
      state.hasOpenedSettings = true;
      state.settingsSection = action.payload;
    },
    settingsClosed: state => {
      state.isSettingsOpen = false;
    },
    shortcutsOpened: state => {
      state.isShortcutsOpen = true;
      state.hasOpenedShortcuts = true;
    },
    shortcutsClosed: state => {
      state.isShortcutsOpen = false;
    },
    // Scroll restoration can interrupt a sheet's exit, so navigation releases its focus scope at once.
    settingsNavigated: state => {
      state.isSettingsOpen = false;
      state.hasOpenedSettings = false;
      state.isDrawerOpen = false;
      state.hasDrawer = false;
    },
    settingsSectionChanged: (state, action: PayloadAction<string | undefined>) => {
      state.settingsSection = action.payload;
    },
    shellViewportChanged: (state, action: PayloadAction<'column' | 'drawer'>) => {
      state.mode = action.payload;
      state.isSidebarPeeked = false;
      state.hasDrawer ||= state.mode === 'drawer';
      if (state.mode === 'column') {
        state.isDrawerOpen = false;
      }
    }
  },
  selectors: {
    selectIsSidebarShown: state => state.mode === 'column' && state.sidebar === 'open',
    selectSidebarWidth: state => state.sidebarWidth,
    selectIsDrawerOpen: state => state.isDrawerOpen,
    selectHasDrawer: state => state.hasDrawer,
    selectShellMode: state => state.mode,
    selectIsSettingsOpen: state => state.isSettingsOpen,
    selectHasOpenedSettings: state => state.hasOpenedSettings,
    selectIsShortcutsOpen: state => state.isShortcutsOpen,
    selectHasOpenedShortcuts: state => state.hasOpenedShortcuts,
    selectSettingsSection: state => state.settingsSection
  }
});

export const {
  shellConnected,
  sidebarToggled,
  sidebarResized,
  sidebarPeekOpened,
  sidebarPeekClosed,
  drawerOpened,
  drawerClosed,
  shellViewportChanged,
  shortcutsOpened,
  shortcutsClosed,
  settingsOpened,
  settingsClosed,
  settingsNavigated,
  settingsSectionChanged
} = chromeSlice.actions;

/*
 * Selectors.
 */

export const {
  selectIsSidebarShown,
  selectSidebarWidth,
  selectIsDrawerOpen,
  selectHasDrawer,
  selectShellMode,
  selectIsSettingsOpen,
  selectHasOpenedSettings,
  selectIsShortcutsOpen,
  selectHasOpenedShortcuts,
  selectSettingsSection
} = chromeSlice.selectors;
