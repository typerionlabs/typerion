/*
 * A library address as the article a reader sees. A notebook's article carries its build as `prepare`
 * reads it, so the library never needs the code that reads one. The library's notebooks are ours, so
 * one that can't be prepared is our bug, and says so with its address rather than drawing an empty
 * article.
 */

import {readConstantsSet} from '#/catalog.ts';
import {formatUnit, formatValue, joinUnit} from '#/formatting.ts';
import {computeNodeSpecifier} from '#/libraryIndex.ts';
import {LIBRARY_NODES, readLibraryNotebook} from '#/notebookCatalog.ts';
import type {ConstantsSet, SourceRecord} from '#/types/constants.ts';

/*
 * Types.
 */

/** What a library address shows: a notebook as an article, or a constants set as its values. */
export type LibraryArticle<Reading> =
  | {
      readonly kind: 'notebook';
      readonly title: string;
      readonly summary: string;
      /** The notebook file's text, which a copy is made from. */
      readonly text: string;
      /** Its build as `prepare` read it. */
      readonly reading: Reading;
    }
  | {
      readonly kind: 'constants';
      readonly title: string;
      readonly summary: string;
      /** The specifier a notebook imports the set by. */
      readonly specifier: string;
      readonly entries: readonly ConstantArticleEntry[];
      readonly sources: readonly SourceRecord[];
    };

/** A constant as its article writes it: its value with its unit, and where the value comes from. */
export type ConstantArticleEntry = {
  readonly name: string;
  readonly value: string;
  readonly description: string;
  readonly source: string;
  readonly cites?: string;
};

type CacheEntry<Reading> = {
  readonly prepared: Promise<Reading>;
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
export function createLibraryArticles<Reading>({
  prepare,
  now = Date.now
}: {
  readonly prepare: (workspace: string, name: string) => Promise<Reading>;
  readonly now?: () => number;
}) {
  const cache = new Map<string, CacheEntry<Reading>>();
  const readPrepared = (sha256: string, workspace: string, name: string): Promise<Reading> => {
    const cached = cache.get(sha256);
    const isFresh =
      cached !== undefined && (cached.failedAt === undefined || now() - cached.failedAt < FAILURE_MS);
    if (cached !== undefined && isFresh) {
      // Read most recently, so the oldest unread one leaves first.
      cache.delete(sha256);
      cache.set(sha256, cached);
      return cached.prepared;
    }
    const entry: CacheEntry<Reading> = {prepared: prepare(workspace, name)};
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
    read: async (workspace: string, name: string): Promise<LibraryArticle<Reading> | undefined> => {
      const node = LIBRARY_NODES.find(entry => entry.workspace === workspace && entry.name === name);
      if (node === undefined) {
        return undefined;
      }
      const {title, summary} = node;
      if (node.kind === 'constants') {
        const set = readConstantsSet(workspace, name);
        if (set === undefined) {
          return undefined;
        }
        return {
          kind: 'constants',
          title,
          summary,
          specifier: computeNodeSpecifier(workspace, name),
          entries: computeConstantEntries(set),
          sources: set.sources
        };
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

/** A set's values as the page writes them: each with its unit, in the set's own order. */
function computeConstantEntries(set: ConstantsSet): readonly ConstantArticleEntry[] {
  return set.constants.map(constant => ({
    name: constant.name,
    value: joinUnit(formatValue(constant.value), formatUnit(constant.unit)),
    description: constant.description,
    source: constant.source,
    cites: constant.cites
  }));
}
