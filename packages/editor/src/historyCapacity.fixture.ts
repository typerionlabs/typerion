import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';

import {createBrowserStore} from '#/createBrowserStore.ts';
import {createHistoryDraft} from '#/history.fixture.ts';
import type {HistoryDraft} from '#/history.fixture.ts';

/*
 * Constants.
 */

export const HISTORY_CAPACITY = 75;

/*
 * Helpers.
 */

/** Exercises the maximum merged-list geometry with native source reads, not a merged-store policy.
 * @sideEffect Creates a notebook and its history in IndexedDB.
 */
export async function createHistoryCapacityDraft(): Promise<HistoryDraft> {
  const fixture = await createHistoryDraft(0);
  const store = createBrowserStore({versionLimit: HISTORY_CAPACITY});
  const saved = (await store.readSaved(fixture.id))!;
  const notebook = readNotebookFile(saved.savedText).notebook!;
  for (let index = 1; index <= HISTORY_CAPACITY; index += 1) {
    const answer = await store.versions!.capture(
      fixture.id,
      writeNotebookFile({...notebook, title: `Sampling, step ${index}`}),
      saved.version,
      {reason: 'other-writer'}
    );
    if (answer.kind !== 'captured') {
      throw new Error('The history fixture could not capture its source.');
    }
  }
  return {...fixture, store, host: {...fixture.host, store}};
}
