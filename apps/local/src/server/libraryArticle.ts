/*
 * A library notebook, prepared as the article a reader sees. The library's notebooks are ours, so one that
 * can't be prepared is our bug, and says so with its address rather than drawing an empty article.
 */

import {buildNotebook} from '@typerionlabs/compiler';
import type {CompileTools} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import type {NotebookReaderSource} from '@typerionlabs/editor/reader';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {
  createLibraryResolver,
  LIBRARY_NODES,
  readConstantsSet,
  readLibraryNotebook
} from '@typerionlabs/library';
import type {ConstantsSet} from '@typerionlabs/library';

/*
 * Types.
 */

/** What a library address shows: a notebook as an article, or a constants set as its values. */
export type LibraryArticle =
  | {
      readonly kind: 'notebook';
      readonly title: string;
      readonly summary: string;
      /** The notebook file's text, which a copy is made from. */
      readonly text: string;
      readonly source: NotebookReaderSource;
    }
  | {
      readonly kind: 'constants';
      readonly title: string;
      readonly summary: string;
      readonly set: ConstantsSet;
    };

type CacheEntry = {
  readonly prepared: Promise<NotebookReaderSource>;
  failedAt?: number;
};

/*
 * Constants.
 */

/** The library's notebooks that stay prepared at once, enough for every one the library holds today. */
const PREPARED_LIMIT = 32;

/** How long a failed preparation answers as failed before the next request tries again. */
const FAILURE_MS = 10_000;

/** This machine's compile tools, loaded once, on the first article that needs them. */
const tools: {loading?: Promise<CompileTools>} = {};

/*
 * Helpers.
 */

/**
 * The prepared articles for library addresses, with `prepare` doing each notebook's work, so whether it
 * compiles here or reads a prebuilt snapshot is the caller's choice alone. Each notebook is prepared once
 * per hash, and requests made while it prepares share that one preparation.
 */
export function createLibraryArticles({
  prepare,
  now = Date.now
}: {
  readonly prepare: (notebook: Notebook) => Promise<NotebookReaderSource>;
  readonly now?: () => number;
}) {
  const cache = new Map<string, CacheEntry>();
  const readPrepared = (sha256: string, notebook: Notebook): Promise<NotebookReaderSource> => {
    const cached = cache.get(sha256);
    const isFresh =
      cached !== undefined && (cached.failedAt === undefined || now() - cached.failedAt < FAILURE_MS);
    if (cached !== undefined && isFresh) {
      // Read most recently, so the oldest unread one leaves first.
      cache.delete(sha256);
      cache.set(sha256, cached);
      return cached.prepared;
    }
    const entry: CacheEntry = {prepared: prepare(notebook)};
    entry.prepared.catch(() => {
      entry.failedAt = now();
    });
    cache.delete(sha256);
    cache.set(sha256, entry);
    for (const oldest of cache.keys()) {
      if (cache.size <= PREPARED_LIMIT) {
        break;
      }
      cache.delete(oldest);
    }
    return entry.prepared;
  };
  return {
    /**
     * The article at `<workspace>/<name>`, or `undefined` for an address the library doesn't hold.
     * @throws When a library notebook can't be prepared, naming it.
     */
    read: async (workspace: string, name: string): Promise<LibraryArticle | undefined> => {
      const node = LIBRARY_NODES.find(entry => entry.workspace === workspace && entry.name === name);
      if (node === undefined) {
        return undefined;
      }
      const {title, summary} = node;
      if (node.kind === 'constants') {
        const set = readConstantsSet(workspace, name);
        return set === undefined ? undefined : {kind: 'constants', title, summary, set};
      }
      const snapshot = await readLibraryNotebook(workspace, name);
      if (snapshot === undefined) {
        return undefined;
      }
      const notebook = readNotebookFile(snapshot.source).notebook;
      if (notebook === undefined) {
        throw new Error(`The library notebook ${workspace}/${name} isn't a notebook file.`);
      }
      try {
        const source = await readPrepared(snapshot.sha256, notebook);
        return {kind: 'notebook', title, summary, text: snapshot.source, source};
      } catch (error) {
        throw new Error(`The library notebook ${workspace}/${name} couldn't be prepared.`, {cause: error});
      }
    }
  };
}

/**
 * Builds `notebook` with this machine's compile tools, loaded once, against the library it may import,
 * and prepares its article.
 * @throws When its build has problems, which a library notebook never should.
 */
export async function prepareWithCompiler(notebook: Notebook): Promise<NotebookReaderSource> {
  tools.loading ??= loadCompileTools();
  const build = await buildNotebook(await tools.loading, notebook, createLibraryResolver());
  if (build.problems.length > 0) {
    throw new Error(`Its build has problems: ${build.problems.map(problem => problem.message).join(' ')}`);
  }
  return prepareNotebookReader({notebook, build});
}
