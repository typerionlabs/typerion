import {expect, test} from 'vite-plus/test';

import {allocateHeadingIds, computeHeadingSlug} from '#/headingIds.ts';

/*
 * Tests.
 */

test.each([
  ['Hello, World!', 'hello-world'],
  ['Café 中文 Привет', 'café-中文-привет'],
  ['a_b-c', 'a_b-c'],
  ['!!!', 'heading'],
  ['cell-intro', 'heading-cell-intro'],
  ['book-note-1', 'heading-book-note-1'],
  ['book-intro-note-ref-1-1', 'heading-book-intro-note-ref-1-1'],
  ['settings', 'heading-settings'],
  ['notebooks-sidebar', 'heading-notebooks-sidebar']
])('keeps %s distinct from structural anchors', (text, expected) => {
  expect(computeHeadingSlug(text)).toBe(expected);
});

test('suffix claims include earlier suffixed headings, with a fresh namespace per notebook', () => {
  const slugs = ['results', 'results-1', 'results', 'results-1', 'results'];
  expect(allocateHeadingIds(slugs)).toEqual([
    'results',
    'results-1',
    'results-2',
    'results-1-1',
    'results-3'
  ]);
  expect(allocateHeadingIds(['results'])).toEqual(['results']);
});
