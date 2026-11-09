import type {Store} from '@reduxjs/toolkit';

import {
  keyBindingsChanged,
  preferencesLoaded,
  readStoredKeyBindings,
  selectKeyBindings
} from '#/state/preferences.ts';
import type {EditorState} from '#/state/store.ts';

const KEY_BINDINGS_STORAGE_KEY = 'typerion:key-bindings';

/** @sideEffect Connects one page's Redux preference to browser storage and other tabs. */
export function connectBrowserPreferences(store: Store<EditorState>, browser: Window): () => void {
  const read = () => {
    try {
      return readStoredKeyBindings(browser.localStorage.getItem(KEY_BINDINGS_STORAGE_KEY));
    } catch {
      return selectKeyBindings(store.getState());
    }
  };
  if (!store.getState().preferences.hasLoaded) {
    store.dispatch(preferencesLoaded(read()));
  }
  const previous = {choice: selectKeyBindings(store.getState())};
  const unsubscribe = store.subscribe(() => {
    const choice = selectKeyBindings(store.getState());
    if (choice === previous.choice) {
      return;
    }
    previous.choice = choice;
    try {
      if (choice === 'vim') {
        browser.localStorage.setItem(KEY_BINDINGS_STORAGE_KEY, choice);
      } else {
        browser.localStorage.removeItem(KEY_BINDINGS_STORAGE_KEY);
      }
    } catch {
      // Redux keeps a usable choice for this page even when browser storage is blocked.
    }
  });
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY_BINDINGS_STORAGE_KEY || event.key === null) {
      const choice = readStoredKeyBindings(event.newValue);
      previous.choice = choice;
      store.dispatch(keyBindingsChanged(choice));
    }
  };
  browser.addEventListener('storage', onStorage);
  return () => {
    unsubscribe();
    browser.removeEventListener('storage', onStorage);
  };
}
