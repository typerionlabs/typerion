import {expect, onTestFinished, test, vi} from 'vitest';

import {connectBrowserPreferences} from '#/browserPreferences.ts';
import {keyBindingsChanged, selectKeyBindings} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';

const STORAGE_KEY = 'typerion:key-bindings';

test('the page loads a browser choice, persists edits and follows validated cross-tab changes', () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  onTestFinished(() => restore(previous));
  localStorage.setItem(STORAGE_KEY, 'vim');
  const store = createEditorStore();
  const disconnect = connectBrowserPreferences(store, window);
  onTestFinished(disconnect);
  expect(selectKeyBindings(store.getState())).toBe('vim');
  store.dispatch(keyBindingsChanged('standard'));
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: 'vim'}));
  expect(selectKeyBindings(store.getState())).toBe('vim');
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: 'not-a-mode'}));
  expect(selectKeyBindings(store.getState())).toBe('standard');
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: 'vim'}));
  window.dispatchEvent(new StorageEvent('storage', {key: null, newValue: null}));
  expect(selectKeyBindings(store.getState())).toBe('standard');
});

test('blocked storage still changes this page and survives effect reconnection without a singleton', () => {
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  onTestFinished(() => {
    get.mockRestore();
    set.mockRestore();
  });
  const store = createEditorStore();
  const disconnect = connectBrowserPreferences(store, window);
  store.dispatch(keyBindingsChanged('vim'));
  expect(selectKeyBindings(store.getState())).toBe('vim');
  disconnect();
  const reconnect = connectBrowserPreferences(store, window);
  onTestFinished(reconnect);
  expect(selectKeyBindings(store.getState())).toBe('vim');
  const other = createEditorStore();
  const disconnectOther = connectBrowserPreferences(other, window);
  onTestFinished(disconnectOther);
  expect(selectKeyBindings(other.getState())).toBe('standard');
});

function restore(value: string | null): void {
  if (value === null) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, value);
}
