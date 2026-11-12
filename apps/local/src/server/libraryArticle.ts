/*
 * A library notebook, read as the article a reader sees from the build the library keeps for it. The
 * library's notebooks are ours, so one whose build can't be loaded is our bug, and says so with its
 * address rather than drawing an empty article. A build core can't read says why on the page.
 */

import {readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {LIBRARY_NODES, readConstantsSet, readLibraryNotebook} from '@typerionlabs/library';
import type {ConstantsSet} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';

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
      /** Its build as core read it, or why it can't be shown. */
      readonly reading: ReaderBuildReading;
    }
  | {
      readonly kind: 'constants';
      readonly title: string;
      readonly summary: string;
      readonly set: ConstantsSet;
    };

type CacheEntry = {
  readonly prepared: Promise<ReaderBuildReading>;
  failedAt?: number;
};

/*
 * Constants.
 */

/** The library's notebooks that stay prepared at once, enough for every one the library holds today. */
const PREPARED_LIMIT = 32;

/** How long a failed preparation answers as failed before the next request tries again. */
const FAILURE_MS = 10_000;

/*
 * Helpers.
 */

/**
 * The prepared articles for library addresses, with `prepare` reading each notebook's build. Each notebook
 * is prepared once per hash, and requests made while it prepares share that one preparation.
 */
export function createLibraryArticles({
  prepare,
  now = Date.now
}: {
  readonly prepare: (workspace: string, name: string) => Promise<ReaderBuildReading>;
  readonly now?: () => number;
}) {
  const cache = new Map<string, CacheEntry>();
  const readPrepared = (sha256: string, workspace: string, name: string): Promise<ReaderBuildReading> => {
    const cached = cache.get(sha256);
    const isFresh =
      cached !== undefined && (cached.failedAt === undefined || now() - cached.failedAt < FAILURE_MS);
    if (cached !== undefined && isFresh) {
      // Read most recently, so the oldest unread one leaves first.
      cache.delete(sha256);
      cache.set(sha256, cached);
      return cached.prepared;
    }
    const entry: CacheEntry = {prepared: prepare(workspace, name)};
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
      try {
        const reading = await readPrepared(snapshot.sha256, workspace, name);
        return {kind: 'notebook', title, summary, text: snapshot.source, reading};
      } catch (error) {
        throw new Error(`The library notebook ${workspace}/${name} couldn't be prepared.`, {cause: error});
      }
    }
  };
}

/**
 * The build the library keeps for `<workspace>/<name>`, as core reads it against the notebook's text.
 * @throws When the library holds no build for it, which its test stops before it ships.
 */
export async function readBuiltArticle(workspace: string, name: string): Promise<ReaderBuildReading> {
  const build = await readLibraryBuild(workspace, name);
  if (build === undefined) {
    throw new Error(`The library holds no build for ${workspace}/${name}.`);
  }
  return readReaderBuild(build.stored, build.text);
}
