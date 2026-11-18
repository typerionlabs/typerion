import {expect, test} from 'vitest';

import {readLibrarySearch} from '#/schemas/librarySearch.ts';

/*
 * Tests.
 */

test('reads a definition named as TypeScript, Python or R write names, and nothing else, as none', () => {
  for (const name of ['computeGlowColor', 'warm_distance_au', 'measured.by.name', '$store', 'größe']) {
    expect(readLibrarySearch({definition: name})).toEqual({definition: name});
  }
  for (const definition of ['', 'a b', '<script>', '1st', 'x'.repeat(129), ['a'], 7]) {
    expect(readLibrarySearch({definition})).toEqual({});
  }
  expect(readLibrarySearch({})).toEqual({});
});
