import {expect, onTestFinished, test, vi} from 'vitest';

import {
  connectBrowserPreferences,
  readBrowserPreferences,
  restoreBrowserPreferences
} from '#/browserPreferences.ts';
import {createAppStore} from '#/state/app.ts';
import {keyBindingsChanged, selectKeyBindings} from '#/state/preferences.ts';

const STORAGE_KEY = 'typerion:key-bindings';

test('the page loads a browser choice, persists edits and follows validated cross-tab changes', () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  onTestFinished(() => restore(previous));
  localStorage.setItem(STORAGE_KEY, 'vim');
  const store = createAppStore();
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
  const store = createAppStore();
  const disconnect = connectBrowserPreferences(store, window);
  store.dispatch(keyBindingsChanged('vim'));
  expect(selectKeyBindings(store.getState())).toBe('vim');
  disconnect();
  const reconnect = connectBrowserPreferences(store, window);
  onTestFinished(reconnect);
  expect(selectKeyBindings(store.getState())).toBe('vim');
  const other = createAppStore();
  const disconnectOther = connectBrowserPreferences(other, window);
  onTestFinished(disconnectOther);
  expect(selectKeyBindings(other.getState())).toBe('standard');
});

test('only explicit key changes emit and cross-tab updates do not write back', () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  onTestFinished(() => restore(previous));
  localStorage.setItem(STORAGE_KEY, 'vim');
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  const removes = vi.spyOn(Storage.prototype, 'removeItem');
  onTestFinished(() => {
    writes.mockRestore();
    removes.mockRestore();
  });
  const changes = vi.fn();
  const store = createAppStore();
  const disconnect = connectBrowserPreferences(store, window, changes);
  expect(changes).not.toHaveBeenCalled();
  expect(readBrowserPreferences(store, window).keyBindings).toBe('vim');
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: 'standard'}));
  expect(selectKeyBindings(store.getState())).toBe('standard');
  expect(writes).not.toHaveBeenCalled();
  expect(removes).not.toHaveBeenCalled();
  expect(changes).not.toHaveBeenCalled();
  store.dispatch(keyBindingsChanged('vim'));
  expect(changes).toHaveBeenCalledExactlyOnceWith({key: 'keyBindings', value: 'vim'});
  disconnect();
  const reconnect = connectBrowserPreferences(store, window, changes);
  onTestFinished(reconnect);
  expect(changes).toHaveBeenCalledTimes(1);
  restoreBrowserPreferences(store, window, {});
  expect(selectKeyBindings(store.getState())).toBe('standard');
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  expect(changes).toHaveBeenCalledTimes(1);
});

function restore(value: string | null): void {
  if (value === null) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, value);
}
