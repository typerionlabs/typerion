import type {NotebookStore} from '#/types/host.ts';

/**
 * Coordinates an accepted removal with the savers that could otherwise journal it again.
 * @sideEffect Returned helpers register savers and remove stored notebooks.
 */
export function createDraftSessions() {
  const stores = new WeakMap<NotebookStore, Map<string, Set<() => void>>>();
  return {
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
      if (notebooks === undefined || sessions === undefined) {
        return;
      }
      notebooks.delete(notebookId);
      if (notebooks.size === 0) {
        stores.delete(store);
      }
      for (const discard of sessions) {
        discard();
      }
    }
  };
}
