import {expect, test} from 'vitest';

import {checkIsNotebookPath} from '#/schemas/notebookFolder.ts';

/*
 * Tests.
 */

test.each(['stars.typerion.md', 'notes/deep/stars.typerion.md', 'a b/été.typerion.md'])(
  '%j is a notebook path',
  path => {
    expect(checkIsNotebookPath(path)).toBe(true);
  }
);

test.each([
  '.typerion.md',
  'stars.md',
  '/stars.typerion.md',
  '../stars.typerion.md',
  'notes/./stars.typerion.md',
  'notes//stars.typerion.md',
  '.git/stars.typerion.md',
  'C:/stars.typerion.md',
  'notes\\stars.typerion.md',
  'line\nbreak.typerion.md'
])('%j is not', path => {
  expect(checkIsNotebookPath(path)).toBe(false);
});
