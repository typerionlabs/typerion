import {vi} from 'vitest';

import {createBrowserStore} from '#/createBrowserStore.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Helpers.
 */

/**
 * A store for a page that has gone, as a closed tab's: it holds no page lock, so other pages may take
 * and drop its journals.
 */
export function createClosedPageStore(): NotebookStore {
  const request = vi.spyOn(navigator.locks, 'request').mockResolvedValue(undefined);
  try {
    return createBrowserStore();
  } finally {
    request.mockRestore();
  }
}
