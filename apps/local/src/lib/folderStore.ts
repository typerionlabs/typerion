/*
 * A folder of notebooks on this machine, as the page sees it through the app's server. Each notebook's id
 * is its file's path inside the folder. Changes on disk arrive as Server-Sent Events, each a change the
 * page may have missed, so an open notebook reads its file again and lists refresh.
 *
 * The server may rename a file when its title changes. An editor open on it keeps the id it opened, and
 * the store sends its requests on to the file's new path, so the editor goes on as it was.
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
 * Types.
 */

/** The folder's store, which also says where this page's notebooks moved. */
export type FolderStore = NotebookStore & {
  /**
   * The id this page's editor holds for the notebook at `id`: the path it opened while the file has
   * since moved, and a key that changes once that path names another notebook.
   */
  readonly readSession: (id: string) => {readonly id: string; readonly key: string};
  /** Where the notebook this page knew at `id` is now. */
  readonly readCurrentId: (id: string) => string;
  /** Hears each rename this page learns of. Returns how to stop. */
  readonly subscribeMoves: (listener: () => void) => () => void;
};

type SaveAnswer = Awaited<ReturnType<NotebookStore['save']>>;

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
export function createFolderStore(): FolderStore {
  const kept: {list: readonly NotebookSummary[]} = {list: []};
  const listeners = new Set<(change?: NotebookChange) => void>();
  const opened = new Set<string>();
  const events: {source: EventSource | undefined; hasOpened: boolean} = {source: undefined, hasOpened: false};
  const moves = createMoves();

  const tell = (ids: readonly string[]): void => {
    const named = new Set(ids.flatMap(id => [id, ...moves.listSources(id)]));
    for (const listener of listeners) {
      listener();
      for (const notebookId of named) {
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
  const readText = async (id: string) => {
    const at = moves.resolve(id);
    const file = await askFolder(notebookTextSchema, 'notebook', {searchParams: {id: at}});
    if (file !== undefined) {
      moves.know(at, file.version);
    }
    return file;
  };
  /** A written version's answer, which says where the notebook is when its file moved. */
  const settle = (at: string, answer: v.InferOutput<typeof saveAnswerSchema> | undefined): SaveAnswer => {
    if (answer === undefined) {
      return {kind: 'refused', message: 'The saved notebook is no longer available.'};
    }
    if (answer.kind !== 'saved') {
      return answer;
    }
    moves.record(at, answer.id ?? at, answer.version);
    tellWritten();
    const {id: _movedTo, ...saved} = answer;
    return saved;
  };

  return {
    readSession: id => moves.readSession(id),
    readCurrentId: id => moves.resolve(id),
    subscribeMoves: listener => moves.subscribe(listener),
    list: async () => {
      const ticket = moves.issueList();
      const answer = await askFolder(notebookListSchema, 'notebooks');
      if (answer === undefined) {
        throw new StoreRefusal('This app has no folder of notebooks.');
      }
      moves.retireListed(answer.notebooks, ticket);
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
      moves.retire(created.id);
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
      const at = moves.route(id, over);
      return settle(at, await askFolder(saveAnswerSchema, 'save', {json: {id: at, text, over, capture}}));
    },
    versions: {
      list: id =>
        answerRefusals(async () => {
          const answer = await askFolder(versionListAnswerSchema, 'versions', {
            searchParams: {id: moves.resolve(id)}
          });
          return answer ?? {kind: 'ok', value: []};
        }),
      read: (id, versionId) =>
        answerRefusals(async () => {
          const answer = await askFolder(versionTextAnswerSchema, 'version', {
            searchParams: {id: moves.resolve(id), version: versionId}
          });
          if (answer?.kind !== 'ok') {
            return answer ?? {kind: 'ok', value: undefined};
          }
          return {kind: 'ok', value: answer.value};
        }),
      capture: (id, text, over, capture) =>
        answerRefusals(async () => {
          const answer = await askFolder(captureAnswerSchema, 'capture', {
            json: {id: moves.route(id, over), text, over, capture}
          });
          return answer ?? {kind: 'refused', message: 'The saved notebook is no longer available.'};
        }),
      revert: (id, versionId, over) =>
        answerRefusals(async () => {
          const at = moves.route(id, over);
          return settle(at, await askFolder(saveAnswerSchema, 'revert', {json: {id: at, versionId, over}}));
        })
    },
    // A page going away can't wait for an answer, so its text is sent to be saved over the version it
    // was written over. A file changed since keeps its text, as any conflicting save does.
    journal: (id, text, over) => {
      const body = new Blob([JSON.stringify({id: moves.route(id, over), text, over})], {
        type: 'application/json'
      });
      navigator.sendBeacon(`${FOLDER_API_PATH}save`, body);
    },
    dropJournal: () => undefined,
    remove: async (id, options) => {
      const answer = await askFolder(removeAnswerSchema, 'remove', {
        json: {id: moves.route(id, options?.over), over: options?.over, historyOver: options?.historyOver}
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

/**
 * The page's record of renamed files. A move from a path that names another notebook again, as a new
 * one made there, is retired: the path is that notebook's now, but a write over the moved notebook's
 * version still reaches it, so an editor closing on it keeps its last edits.
 */
function createMoves() {
  const moves = new Map<string, string>();
  const retired = new Set<string>();
  const generations = new Map<string, number>();
  /** The list each move was recorded after, so a list asked for before the move never retires it. */
  const movedAfter = new Map<string, number>();
  const versions = new Map<string, string>();
  const lists = {issued: 0};
  const listeners = new Set<() => void>();

  const resolve = (id: string): string => {
    const next = retired.has(id) ? undefined : moves.get(id);
    return next === undefined ? id : resolve(next);
  };
  const retire = (id: string): void => {
    if (!moves.has(id) || retired.has(id)) {
      return;
    }
    retired.add(id);
    generations.set(id, (generations.get(id) ?? 0) + 1);
  };
  const findSource = (id: string): string | undefined =>
    [...moves].find(([from, to]) => to === id && !retired.has(from))?.[0];
  const readSessionId = (id: string): string => {
    const source = findSource(id);
    return source === undefined ? id : readSessionId(source);
  };

  return {
    resolve,
    retire,
    /** Where a write over `over` goes: a retired path's moved notebook when that's the version it holds. */
    route: (id: string, over: string | undefined): string => {
      const moved = moves.get(id);
      if (retired.has(id) && moved !== undefined && versions.get(resolve(moved)) === over) {
        return resolve(moved);
      }
      return resolve(id);
    },
    know: (id: string, version: string): void => {
      versions.set(id, version);
    },
    /** @sideEffect Records the version written at `at`, and the move to `now` when the file moved. */
    record: (at: string, now: string, version: string): void => {
      versions.set(now, version);
      if (now === at) {
        return;
      }
      // The notebook at `at` now is the one that moved, whatever moved from there before.
      moves.set(at, now);
      retired.delete(at);
      // The new path holds a file now, so it never leads on to an older notebook.
      moves.delete(now);
      retired.delete(now);
      movedAfter.set(at, lists.issued);
      for (const listener of listeners) {
        listener();
      }
    },
    /** The old paths this page's editors may still name the notebook at `id` by. */
    listSources: (id: string): readonly string[] =>
      [...moves.keys()].filter(from => !retired.has(from) && resolve(from) === id),
    readSession: (id: string) => {
      const sessionId = readSessionId(id);
      return {id: sessionId, key: `${sessionId}#${generations.get(sessionId) ?? 0}`};
    },
    issueList: (): number => {
      lists.issued += 1;
      return lists.issued;
    },
    /** @sideEffect Retires each move whose old path a list asked for since then still shows. */
    retireListed: (rows: readonly NotebookSummary[], ticket: number): void => {
      for (const row of rows) {
        if ((movedAfter.get(row.id) ?? ticket) < ticket) {
          retire(row.id);
        }
      }
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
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
