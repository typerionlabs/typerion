import {expect, test, vi} from 'vitest';

import {createLibraryArticles} from '#/articles.ts';

/*
 * Constants.
 */

const STARS = {workspace: 'examples', name: 'stars'};

/*
 * Tests.
 */

test('a constants set is its values as its article writes them, and an address the library lacks is none', async () => {
  const articles = createLibraryArticles({prepare: () => Promise.reject(new Error('Not a notebook.'))});

  expect(await articles.read('constants', 'physics')).toMatchObject({
    kind: 'constants',
    specifier: 'typerion:constants/physics',
    entries: expect.arrayContaining([
      expect.objectContaining({name: 'SPEED_OF_LIGHT', value: '299792458 m/s'})
    ])
  });
  expect(await articles.read('examples', 'missing')).toBeUndefined();
});

test('concurrent first reads of one notebook both resolve', async () => {
  const prepare = vi.fn(async () => 'read');
  const articles = createLibraryArticles({prepare});

  const [first, second] = await Promise.all([readStars(articles), readStars(articles)]);

  expect(first).toMatchObject({kind: 'notebook', title: 'The colors of stars', reading: 'read'});
  expect(second).toMatchObject({kind: 'notebook', reading: 'read'});
});

test('a settled preparation is reused by later reads', async () => {
  const prepare = vi.fn(async () => 'read');
  const articles = createLibraryArticles({prepare});

  await readStars(articles);
  expect(await readStars(articles)).toMatchObject({reading: 'read'});

  expect(prepare).toHaveBeenCalledOnce();
});

test('a failed preparation says which notebook, and the next read prepares it again', async () => {
  const prepare = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error('Its build is missing.'))
    .mockResolvedValue('read');
  const articles = createLibraryArticles({prepare});

  await expect(readStars(articles)).rejects.toThrow(
    "The library notebook examples/stars couldn't be prepared."
  );
  expect(await readStars(articles)).toMatchObject({reading: 'read'});

  expect(prepare).toHaveBeenCalledTimes(2);
});

test('a preparation that never settles does not hold up a later read', async () => {
  const prepare = vi
    .fn<() => Promise<string>>()
    .mockReturnValueOnce(new Promise<string>(() => {}))
    .mockResolvedValue('read');
  const articles = createLibraryArticles({prepare});

  void readStars(articles);

  expect(await readStars(articles)).toMatchObject({reading: 'read'});
});

/*
 * Helpers.
 */

function readStars(articles: ReturnType<typeof createLibraryArticles<string>>) {
  return articles.read(STARS.workspace, STARS.name);
}
