import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';

import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import type {EditorHost, NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

export type HistoryDraft = {readonly store: NotebookStore; readonly host: EditorHost; readonly id: string};

/*
 * Constants.
 */

const HISTORY_TEXT = `---
typerion: 1
title: Sampling, explained
summary: What happens when we take a larger sample?
---

\`\`\`ts {#sample}
export const samples = [4, 7, 6, 9];
export const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
\`\`\`
`;

/*
 * Helpers.
 */

/** @sideEffect Creates an isolated notebook with real browser history for a story or test. */
export async function createHistoryDraft(count: number): Promise<HistoryDraft> {
  const store = createBrowserStore();
  const notebook = readNotebookFile(HISTORY_TEXT).notebook!;
  const created = await store.create(notebook);
  for (const index of Array.from({length: count}, (_, position) => position)) {
    const text = writeNotebookFile({...notebook, title: `Sampling, step ${index + 1}`});
    const answer = await store.versions!.capture(created.id, text, created.version, {reason: 'other-writer'});
    if (answer.kind !== 'captured') {
      throw new Error('The history fixture could not capture its source.');
    }
  }
  const host = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  return {store, host, id: created.id};
}
