import {afterEach, expect, test, vi} from 'vitest';

import {createLibraryArticles} from '#/articles.ts';

/*
 * Constants.
 */

const STARS = {workspace: 'examples', name: 'stars'};

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test('a constants set is its values as its article writes them, and an address the library lacks is none', async () => {
  const articles = createLibraryArticles({prepare: () => Promise.reject(new Error('Not a notebook.'))});

  expect(await articles.read('physics', 'constants')).toMatchObject({
    kind: 'constants',
    specifier: 'typerion:physics/constants',
    entries: expect.arrayContaining([
      expect.objectContaining({name: 'SPEED_OF_LIGHT', value: '299792458 m/s'})
    ])
  });
  expect(await articles.read('examples', 'missing')).toBeUndefined();
});

test('requests for one notebook share one preparation, which later reads reuse', async () => {
  const prepare = vi.fn(async () => 'read');
  const articles = createLibraryArticles({prepare});

  await Promise.all([articles.read(STARS.workspace, STARS.name), articles.read(STARS.workspace, STARS.name)]);
  const article = await articles.read(STARS.workspace, STARS.name);

  expect(prepare).toHaveBeenCalledOnce();
  expect(article).toMatchObject({kind: 'notebook', title: 'The colors of stars', reading: 'read'});
});

test('a failed preparation says which notebook, and is tried again only once a retry is due', async () => {
  vi.useFakeTimers();
  const prepare = vi.fn(() => Promise.reject(new Error('Its build is missing.')));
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
