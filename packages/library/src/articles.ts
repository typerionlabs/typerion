/*
 * A library address as the article a reader sees. A notebook's article carries its build as `prepare`
 * reads it, so the library never needs the code that reads one. The library's notebooks are ours, so
 * one that can't be prepared is our bug, and says so with its address rather than drawing an empty
 * article.
 */

import {readConstantsSet} from '#/catalog.ts';
import {formatConstantSource, formatUnit, formatValue, joinUnit} from '#/formatting.ts';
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

/*
 * Constants.
 */

/** The library's notebooks that stay prepared at once, enough for every one the library holds today. */
const PREPARED_LIMIT = 32;

/*
 * Helpers.
 */

/**
 * The prepared articles for library addresses, with `prepare` reading each notebook's build. Each notebook
 * is kept once prepared, per hash. Only a settled preparation is kept: a host such as a Workers isolate
 * shares this across requests, and a promise left pending by a canceled request would hang every later
 * one. So requests made while a notebook first prepares each prepare it, which costs a repeat of its
 * build and record reads, and a failed preparation is tried again by the next request.
 */
export function createLibraryArticles<Reading>({
  prepare
}: {
  readonly prepare: (workspace: string, name: string) => Promise<Reading>;
}) {
  const cache = new Map<string, Reading>();
  const readPrepared = async (sha256: string, workspace: string, name: string): Promise<Reading> => {
    const cached = cache.get(sha256);
    if (cached !== undefined) {
      // Read most recently, so the oldest unread one leaves first.
      cache.delete(sha256);
      cache.set(sha256, cached);
      return cached;
    }
    const prepared = await prepare(workspace, name);
    cache.delete(sha256);
    cache.set(sha256, prepared);
    for (const oldest of cache.keys()) {
      if (cache.size <= PREPARED_LIMIT) {
        break;
      }
      cache.delete(oldest);
    }
    return prepared;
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
    source: formatConstantSource(constant),
    cites: constant.cites
  }));
}
