import {combineSlices, configureStore} from '@reduxjs/toolkit';
import type {CombinedSliceReducer, EnhancedStore, WithSlice} from '@reduxjs/toolkit';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {chromeSlice} from '#/state/chrome.ts';
import {preferencesSlice} from '#/state/preferences.ts';

export type AppState = WithSlice<typeof chromeSlice> & WithSlice<typeof preferencesSlice>;
export type AppStore = EnhancedStore<AppState> & {readonly reducer: CombinedSliceReducer<AppState>};

/** Each page or server request owns its reducer's injection registry as well as its store. */
export function createAppStore(): AppStore {
  const reducer = combineSlices(chromeSlice, preferencesSlice);
  const store = configureStore({reducer});
  return Object.assign(store, {reducer});
}

export const useAppDispatch = useDispatch.withTypes<AppStore['dispatch']>();
export const useAppSelector = useSelector.withTypes<AppState>();
export const useAppStore = useStore.withTypes<AppStore>();
