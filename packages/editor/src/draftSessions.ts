import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

type DraftAccessOwner = {api: DraftActionApi | undefined; isClosed: boolean};
type DraftAccessState = {
  readonly owners: Set<DraftAccessOwner>;
  readonly listeners: Set<() => void>;
};

/**
 * Coordinates an accepted removal with the savers that could otherwise journal it again.
 * @sideEffect Returned helpers track mounted editors and remove stored notebooks.
 */
export function createDraftSessions() {
  const stores = new WeakMap<NotebookStore, Map<string, Set<() => void>>>();
  const accessStores = new WeakMap<NotebookStore, Map<string, DraftAccessState>>();

  const getState = (store: NotebookStore, notebookId: string): DraftAccessState => {
    let notebooks = accessStores.get(store);
    if (notebooks === undefined) {
      notebooks = new Map();
      accessStores.set(store, notebooks);
    }
    let state = notebooks.get(notebookId);
    if (state === undefined) {
      state = {owners: new Set<DraftAccessOwner>(), listeners: new Set<() => void>()};
      notebooks.set(notebookId, state);
    }
    return state;
  };
  const readState = (state: DraftAccessState | undefined): DraftActionApi | undefined => {
    if (state === undefined) {
      return undefined;
    }
    let current: DraftActionApi | undefined;
    for (const owner of state.owners) {
      current = owner.api ?? current;
    }
    return current;
  };
  const cleanup = (store: NotebookStore, notebookId: string, state: DraftAccessState): void => {
    const notebooks = accessStores.get(store);
    if (notebooks?.get(notebookId) !== state || state.owners.size !== 0 || state.listeners.size !== 0) {
      return;
    }
    notebooks.delete(notebookId);
    if (notebooks.size === 0) {
      accessStores.delete(store);
    }
  };
  const notify = (state: DraftAccessState, previous: DraftActionApi | undefined): void => {
    if (readState(state) !== previous) {
      for (const listener of state.listeners) {
        listener();
      }
    }
  };
  const retireAccess = (store: NotebookStore, notebookId: string): void => {
    const state = accessStores.get(store)?.get(notebookId);
    if (state === undefined) {
      return;
    }
    const previous = readState(state);
    for (const owner of state.owners) {
      owner.isClosed = true;
    }
    state.owners.clear();
    cleanup(store, notebookId, state);
    notify(state, previous);
  };
  return {
    connectAccess: (store: NotebookStore, notebookId: string) => {
      const state = getState(store, notebookId);
      const owner: DraftAccessOwner = {api: undefined, isClosed: false};
      state.owners.add(owner);
      return {
        update: (api: DraftActionApi): void => {
          if (owner.isClosed) {
            return;
          }
          const previous = readState(state);
          owner.api = api;
          notify(state, previous);
        },
        close: (): void => {
          if (owner.isClosed) {
            return;
          }
          const previous = readState(state);
          owner.isClosed = true;
          state.owners.delete(owner);
          cleanup(store, notebookId, state);
          notify(state, previous);
        }
      };
    },
    readAccess: (store: NotebookStore, notebookId: string): DraftActionApi | undefined =>
      readState(accessStores.get(store)?.get(notebookId)),
    subscribeAccess: (store: NotebookStore, notebookId: string, listener: () => void): (() => void) => {
      const state = getState(store, notebookId);
      state.listeners.add(listener);
      return () => {
        state.listeners.delete(listener);
        cleanup(store, notebookId, state);
      };
    },
    register: (store: NotebookStore, notebookId: string, discard: () => void): (() => void) => {
      let notebooks = stores.get(store);
      if (notebooks === undefined) {
        notebooks = new Map();
        stores.set(store, notebooks);
      }
      let sessions = notebooks.get(notebookId);
      if (sessions === undefined) {
        sessions = new Set();
        notebooks.set(notebookId, sessions);
      }
      sessions.add(discard);
      const owned = sessions;
      return () => {
        const current = stores.get(store);
        if (current?.get(notebookId) !== owned) {
          return;
        }
        owned.delete(discard);
        if (owned.size === 0) {
          current.delete(notebookId);
        }
        if (current.size === 0) {
          stores.delete(store);
        }
      };
    },
    remove: async (store: NotebookStore, notebookId: string): Promise<void> => {
      await store.remove(notebookId);
      const notebooks = stores.get(store);
      const sessions = notebooks?.get(notebookId);
      if (notebooks !== undefined && sessions !== undefined) {
        notebooks.delete(notebookId);
        if (notebooks.size === 0) {
          stores.delete(store);
        }
      }
      retireAccess(store, notebookId);
      if (sessions !== undefined) {
        for (const discard of sessions) {
          discard();
        }
      }
    }
  };
}
