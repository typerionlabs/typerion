import type {NotebookReaderSource} from '@typerionlabs/editor/reader';
import {LIBRARY_NODES} from '@typerionlabs/library';
import {afterEach, expect, test, vi} from 'vitest';

import {createLibraryArticles, prepareWithCompiler} from '#/server/libraryArticle.ts';

/*
 * Constants.
 */

/** Loading the compile tools and building a notebook, on a cold machine. */
const PREPARE_TIMEOUT_MS = 60_000;

const STARS = {workspace: 'examples', name: 'stars'};

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test(
  'every notebook the library lists prepares as an article, with no problems',
  async () => {
    const articles = createLibraryArticles({prepare: prepareWithCompiler});
    const notebooks = LIBRARY_NODES.filter(node => node.kind === 'notebook');

    expect(notebooks.length).toBeGreaterThan(0);
    for (const node of notebooks) {
      const article = await articles.read(node.workspace, node.name);
      expect(article?.kind, `${node.workspace}/${node.name}`).toBe('notebook');
    }
  },
  PREPARE_TIMEOUT_MS
);

test('a constants set is its values, and an address the library lacks is none', async () => {
  const articles = createLibraryArticles({prepare: () => Promise.reject(new Error('Not a notebook.'))});
  const [set] = LIBRARY_NODES.filter(node => node.kind === 'constants');

  expect(await articles.read(set!.workspace, set!.name)).toMatchObject({
    kind: 'constants',
    title: set!.title
  });
  expect(await articles.read('examples', 'missing')).toBeUndefined();
});

test('requests for one notebook share one preparation, which later reads reuse', async () => {
  const prepare = vi.fn(async () => ({}) as NotebookReaderSource);
  const articles = createLibraryArticles({prepare});

  await Promise.all([articles.read(STARS.workspace, STARS.name), articles.read(STARS.workspace, STARS.name)]);
  await articles.read(STARS.workspace, STARS.name);

  expect(prepare).toHaveBeenCalledOnce();
});

test('a failed preparation says which notebook, and is tried again only once a retry is due', async () => {
  vi.useFakeTimers();
  const prepare = vi.fn(() => Promise.reject(new Error('Its build has problems.')));
  const articles = createLibraryArticles({prepare});

  await expect(articles.read(STARS.workspace, STARS.name)).rejects.toThrow(
    "The library notebook examples/stars couldn't be prepared."
  );
  await expect(articles.read(STARS.workspace, STARS.name)).rejects.toThrow();
  expect(prepare).toHaveBeenCalledOnce();

  vi.advanceTimersByTime(10_001);
  await expect(articles.read(STARS.workspace, STARS.name)).rejects.toThrow();
  expect(prepare).toHaveBeenCalledTimes(2);
});
