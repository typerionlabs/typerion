import {readThemeChoice, restoreThemeChoice, subscribeUserThemeChoices} from '@typerionlabs/ui';

import type {AppStore} from '#/state/app.ts';
import {
  keyBindingsChanged,
  preferencesLoaded,
  readStoredKeyBindings,
  selectKeyBindings
} from '#/state/preferences.ts';
import type {KeyBindings} from '#/state/preferences.ts';
import type {PreferenceChange, Preferences} from '#/types/preferences.ts';

/*
 * Constants.
 */

const KEY_BINDINGS_STORAGE_KEY = 'typerion:key-bindings';

/** A failed write belongs to the live page, not an app provider that can be replaced. */
const blockedStorageChoices = new WeakMap<Window, KeyBindings>();

/** @sideEffect Observes this page's choices and explicit user edits. */
export function connectBrowserPreferences(
  store: AppStore,
  browser: Window,
  onChange?: (change: PreferenceChange) => void
): () => void {
  if (!store.getState().preferences.hasLoaded) {
    store.dispatch(preferencesLoaded(readStoredChoice(store, browser)));
  }
  const stopListening = store.startListening({
    actionCreator: keyBindingsChanged,
    effect: action => {
      storeChoice(browser, action.payload);
      onChange?.({key: 'keyBindings', value: action.payload});
    }
  });
  const stopTheme =
    onChange === undefined
      ? undefined
      : subscribeUserThemeChoices(value => onChange({key: 'theme', value}), browser);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY_BINDINGS_STORAGE_KEY || event.key === null) {
      store.dispatch(preferencesLoaded(readStoredKeyBindings(event.newValue)));
    }
  };
  browser.addEventListener('storage', onStorage);
  return () => {
    stopListening();
    stopTheme?.();
    browser.removeEventListener('storage', onStorage);
  };
}

/*
 * Helpers.
 */

/** @sideEffect Reads current browser choices without system-derived defaults. */
export function readBrowserPreferences(store: AppStore, browser: Window): Preferences {
  const theme = readThemeChoice(browser);
  const keyBindings = selectKeyBindings(store.getState());
  if (theme === undefined) {
    if (keyBindings === 'standard') {
      return {};
    }
    return {keyBindings};
  }
  if (keyBindings === 'standard') {
    return {theme};
  }
  return {theme, keyBindings};
}

/** @sideEffect Restores browser choices without emitting user changes. */
export function restoreBrowserPreferences(store: AppStore, browser: Window, preferences: Preferences): void {
  restoreThemeChoice(preferences.theme, browser);
  const choice = preferences.keyBindings ?? 'standard';
  storeChoice(browser, choice);
  store.dispatch(preferencesLoaded(choice));
}

/** @sideEffect Reads this page's stored key-binding choice. */
function readStoredChoice(store: AppStore, browser: Window): KeyBindings {
  const blockedChoice = blockedStorageChoices.get(browser);
  if (blockedChoice !== undefined) {
    return blockedChoice;
  }
  try {
    return readStoredKeyBindings(browser.localStorage.getItem(KEY_BINDINGS_STORAGE_KEY));
  } catch {
    return selectKeyBindings(store.getState());
  }
}

/** @sideEffect Writes this page's key-binding choice. */
function storeChoice(browser: Window, choice: KeyBindings): void {
  try {
    if (choice === 'vim') {
      browser.localStorage.setItem(KEY_BINDINGS_STORAGE_KEY, choice);
    } else {
      browser.localStorage.removeItem(KEY_BINDINGS_STORAGE_KEY);
    }
  } catch {
    blockedStorageChoices.set(browser, choice);
  }
}
