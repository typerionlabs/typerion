/*
 * A folder of notebooks on this machine, as the page sees it through the app's server. Each notebook's id
 * is its file's path inside the folder. Changes on disk arrive as Server-Sent Events, each a change the
 * page may have missed, so an open notebook reads its file again and lists refresh.
 */

import {computeNewNotebook, StoreRefusal} from '@typerionlabs/editor/app';
import type {NotebookChange, NotebookStore, NotebookSummary} from '@typerionlabs/editor/app';
import {BROWSER_HOLDS_NO_FILES} from '@typerionlabs/runtime';
import * as v from 'valibot';

import {askFolder, FOLDER_API_PATH} from '#/lib/folderClient.ts';
import {
  captureAnswerSchema,
  createdSchema,
  folderChangeSchema,
  notebookListSchema,
  notebookTextSchema,
  removeAnswerSchema,
  saveAnswerSchema,
  versionListAnswerSchema,
  versionTextAnswerSchema
} from '#/schemas/notebookFolder.ts';

/*
 * Constants.
 */

const SANDBOX_LABEL_PREFIX = 'file-';

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

const BASE32_BITS = 5;

const FNV_OFFSET = 0xcbf29ce484222325n;

const FNV_PRIME = 0x100000001b3n;

const HASH_MASK = (1n << 64n) - 1n;

/** 64 bits, in base32. */
const SANDBOX_LABEL_LENGTH = 13;

/*
 * Store.
 */

/**
 * The folder's notebooks through the app's server. Nothing is asked of the server until a call, so the
 * store is made while a page server-renders.
 */
export function createFolderStore(): NotebookStore {
  const kept: {list: readonly NotebookSummary[]} = {list: []};
  const listeners = new Set<(change?: NotebookChange) => void>();
  const opened = new Set<string>();
  const events: {source: EventSource | undefined; hasOpened: boolean} = {source: undefined, hasOpened: false};

  const tell = (ids: readonly string[]): void => {
    for (const listener of listeners) {
      listener();
      for (const notebookId of ids) {
        listener({notebookId, isMissed: true});
      }
    }
  };
  /** The page's own writes show at once, since a stream that's closed or reconnecting carries none. */
  const tellWritten = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };
  const listen = (): void => {
    if (events.source !== undefined) {
      return;
    }
    const source = new EventSource(`${FOLDER_API_PATH}events`);
    source.addEventListener('message', event => {
      const parsed = v.safeParse(folderChangeSchema, parseJson(event.data));
      if (parsed.success) {
        tell(parsed.output.ids);
      }
    });
    // A stream that opens again, after an outage or after every listener left, may have missed changes, so
    // lists refresh and every open notebook reads its file again.
    source.addEventListener('open', () => {
      if (events.hasOpened) {
        tell([...opened]);
      }
      events.hasOpened = true;
    });
    events.source = source;
  };
  const readText = async (id: string) => askFolder(notebookTextSchema, 'notebook', {searchParams: {id}});

  return {
    list: async () => {
      const answer = await askFolder(notebookListSchema, 'notebooks');
      if (answer === undefined) {
        throw new StoreRefusal('This app has no folder of notebooks.');
      }
      kept.list = answer.notebooks;
      return answer.notebooks;
    },
    readKeptList: () => kept.list,
    subscribe: onChange => {
      listeners.add(onChange);
      listen();
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) {
          events.source?.close();
          events.source = undefined;
        }
      };
    },
    create: async (notebook, options) => {
      const {writeNotebookFile} = await import('@typerionlabs/format');
      const text = writeNotebookFile(notebook ?? computeNewNotebook());
      const created = await askFolder(createdSchema, 'create', {json: {text, id: options?.id}});
      if (created === undefined) {
        throw new StoreRefusal('This app has no folder of notebooks.');
      }
      tellWritten();
      return created;
    },
    open: async id => {
      const file = await readText(id);
      if (file === undefined) {
        return undefined;
      }
      await assertReadable(id, file.text);
      opened.add(id);
      return computeOpening(id, file);
    },
    readSaved: async id => {
      const file = await readText(id);
      return file === undefined ? undefined : computeOpening(id, file);
    },
    save: async (id, text, over, capture) => {
      const answer = await askFolder(saveAnswerSchema, 'save', {json: {id, text, over, capture}});
      if (answer?.kind === 'saved') {
        tellWritten();
      }
      return answer ?? {kind: 'refused', message: 'The saved notebook is no longer available.'};
    },
    versions: {
      list: id =>
        answerRefusals(async () => {
          const answer = await askFolder(versionListAnswerSchema, 'versions', {searchParams: {id}});
          return answer ?? {kind: 'ok', value: []};
        }),
      read: (id, versionId) =>
        answerRefusals(async () => {
          const answer = await askFolder(versionTextAnswerSchema, 'version', {
            searchParams: {id, version: versionId}
          });
          if (answer?.kind !== 'ok') {
            return answer ?? {kind: 'ok', value: undefined};
          }
          return {kind: 'ok', value: answer.value};
        }),
      capture: (id, text, over, capture) =>
        answerRefusals(async () => {
          const answer = await askFolder(captureAnswerSchema, 'capture', {json: {id, text, over, capture}});
          return answer ?? {kind: 'refused', message: 'The saved notebook is no longer available.'};
        }),
      revert: (id, versionId, over) =>
        answerRefusals(async () => {
          const answer = await askFolder(saveAnswerSchema, 'revert', {json: {id, versionId, over}});
          if (answer?.kind === 'saved') {
            tellWritten();
          }
          return answer ?? {kind: 'refused', message: 'The saved notebook is no longer available.'};
        })
    },
    // A page going away can't wait for an answer, so its text is sent to be saved over the version it
    // was written over. A file changed since keeps its text, as any conflicting save does.
    journal: (id, text, over) => {
      const body = new Blob([JSON.stringify({id, text, over})], {type: 'application/json'});
      navigator.sendBeacon(`${FOLDER_API_PATH}save`, body);
    },
    dropJournal: () => undefined,
    remove: async (id, options) => {
      const answer = await askFolder(removeAnswerSchema, 'remove', {
        json: {id, over: options?.over, historyOver: options?.historyOver}
      });
      opened.delete(id);
      if (answer?.kind !== 'changed') {
        tellWritten();
      }
      return answer ?? {kind: 'removed'};
    },
    readFile: () => Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES})
  };
}

/*
 * Helpers.
 */

/**
 * The sandbox host name of the folder notebook at `id`: a hash of its path, since a path can't name a
 * host, and a prefix no browser draft's id has, so the two never share a sandbox.
 */
export function computeFolderSandboxLabel(id: string): string {
  const hash = [...new TextEncoder().encode(id)].reduce(
    (value, byte) => ((value ^ BigInt(byte)) * FNV_PRIME) & HASH_MASK,
    FNV_OFFSET
  );
  const characters = Array.from({length: SANDBOX_LABEL_LENGTH}, (_, index) => {
    const shift = BigInt(index * BASE32_BITS);
    return BASE32_ALPHABET[Number((hash >> shift) & 31n)];
  });
  return `${SANDBOX_LABEL_PREFIX}${characters.join('')}`;
}

function computeOpening(id: string, file: {readonly text: string; readonly version: string}) {
  return {
    id,
    text: file.text,
    savedText: file.text,
    version: file.version,
    conflict: undefined,
    journals: []
  };
}

/**
 * A file that doesn't read is refused when opened, naming the file and its first problem.
 * @throws `StoreRefusal` when the text isn't a notebook.
 */
async function assertReadable(id: string, text: string): Promise<void> {
  const {readNotebookFile} = await import('@typerionlabs/format');
  const read = readNotebookFile(text);
  const problem = read.problems[0];
  if (read.notebook === undefined && problem !== undefined) {
    throw new StoreRefusal(`${id} can't be read at line ${problem.line}. ${problem.message}`);
  }
}

/** Expected refusals are answers, as the store's versions contract asks. */
async function answerRefusals<Answer>(
  work: () => Promise<Answer>
): Promise<Answer | {readonly kind: 'refused'; readonly message: string}> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StoreRefusal) {
      return {kind: 'refused', message: error.message};
    }
    throw error;
  }
}

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
