import {combineSlices, configureStore, createListenerMiddleware} from '@reduxjs/toolkit';
import type {CombinedSliceReducer, EnhancedStore, TypedStartListening, WithSlice} from '@reduxjs/toolkit';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {chromeSlice} from '#/state/chrome.ts';
import {preferencesSlice} from '#/state/preferences.ts';

/*
 * Types.
 */

export type AppState = WithSlice<typeof chromeSlice> & WithSlice<typeof preferencesSlice>;
export type AppStore = EnhancedStore<AppState> & {
  readonly reducer: CombinedSliceReducer<AppState>;
  readonly startListening: TypedStartListening<AppState>;
};

/*
 * Store.
 */

/** Each page or server request owns its reducer's injection registry as well as its store. */
export function createAppStore(): AppStore {
  const reducer = combineSlices(chromeSlice, preferencesSlice);
  const listener = createListenerMiddleware<AppState>();
  const store = configureStore({
    reducer,
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listener.middleware)
  });
  return Object.assign(store, {reducer, startListening: listener.startListening});
}

/*
 * Hooks.
 */

export const useAppDispatch = useDispatch.withTypes<AppStore['dispatch']>();
export const useAppSelector = useSelector.withTypes<AppState>();
export const useAppStore = useStore.withTypes<AppStore>();
