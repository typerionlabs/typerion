import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';

import {createMemoryHost} from '#/host.fixture.ts';
import type {EditorHost, NotebookChange, NotebookStore} from '#/types/host.ts';

/*
 * Constants.
 */

const AGENT = {name: "Milo's agent"} as const;

/*
 * Helpers.
 */

/**
 * A host over `text`, with a draft slot so the open notebook has its access, and an agent that saves a
 * newer version and says so, as a hosted store does when an agent saves.
 * @sideEffect The agent writes the host's store and notifies its editors.
 */
export function createFollowedHost(options: {
  readonly id: string;
  readonly text: string;
  readonly sandboxOrigin: string;
}): {
  readonly host: EditorHost;
  readonly store: NotebookStore;
  readonly saveAsAgent: (change: (notebook: Notebook) => Notebook) => Promise<string>;
} {
  const memory = createMemoryHost({
    sandboxOrigin: options.sandboxOrigin,
    notebooks: {[options.id]: options.text}
  });
  const listeners = new Set<(change?: NotebookChange) => void>();
  const store: NotebookStore = {
    ...memory.store,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const saveAsAgent = async (change: (notebook: Notebook) => Notebook): Promise<string> => {
    const latest = await store.readSaved(options.id);
    const notebook = latest === undefined ? undefined : readNotebookFile(latest.savedText).notebook;
    if (latest === undefined || notebook === undefined) {
      throw new Error('The followed notebook must read.');
    }
    const answer = await store.save(options.id, writeNotebookFile(change(notebook)), latest.version);
    if (answer.kind !== 'saved') {
      throw new Error(`The agent's save was refused: ${answer.kind}.`);
    }
    for (const listener of listeners) {
      listener({notebookId: options.id, version: answer.version, by: AGENT});
    }
    return answer.version;
  };
  return {host: {...memory, store, slots: {draftAction: () => undefined}}, store, saveAsAgent};
}

/** `notebook` with the cell named `cellName` holding `source`. */
export function withCellSource(notebook: Notebook, cellName: string, source: string): Notebook {
  return {
    ...notebook,
    cells: notebook.cells.map(cell => (cell.name === cellName ? {...cell, source} : cell))
  };
}
