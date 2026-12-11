import {expect, test} from 'vitest';

import {createLibraryResolver} from '#/bindings.ts';
import {computeIndexSections, readLibraryPreviewCard, searchLibraryNodes} from '#/libraryIndex.ts';
import {LIBRARY_NODES} from '#/notebookCatalog.ts';

/*
 * Tests.
 */

test("each library node is a card at its own address, under its section's heading, in the library's order", () => {
  const sections = computeIndexSections(
    [
      {section: 'articles', heading: 'Articles', id: 'articles'},
      {section: 'constants', heading: 'Constants', id: 'constants'}
    ],
    [
      {
        kind: 'constants',
        workspace: 'constants',
        name: 'math',
        section: 'constants',
        title: 'Math',
        summary: 'Pi.'
      },
      {
        kind: 'notebook',
        workspace: 'examples',
        name: 'stars',
        section: 'articles',
        title: 'Stars',
        summary: 'Heat.'
      },
      {
        kind: 'constants',
        workspace: 'constants',
        name: 'physics',
        section: 'constants',
        title: 'Physics',
        summary: 'c.'
      }
    ]
  );

  expect(sections).toEqual([
    {
      id: 'articles',
      heading: 'Articles',
      cards: [
        {
          href: '/examples/stars',
          title: 'Stars',
          summary: 'Heat.',
          preview: expect.any(Object)
        }
      ]
    },
    {
      id: 'constants',
      heading: 'Constants',
      cards: [
        {href: '/constants/math', title: 'Math', summary: 'Pi.', preview: undefined},
        {href: '/constants/physics', title: 'Physics', summary: 'c.', preview: undefined}
      ]
    }
  ]);
});

test('an import being typed lists the library by prefix or by `typerion`, so scattered letters still find a node', () => {
  const nodes = LIBRARY_NODES.filter(
    node => (node.workspace === 'examples' && node.name === 'stars') || node.name === 'physics'
  );
  const search = (query: string) => searchLibraryNodes(nodes, query).map(entry => entry.specifier);
  const both = ['typerion:examples/stars', 'typerion:constants/physics'];

  expect(search('typerion:stars')).toEqual(both);
  expect(search('typ')).toEqual(both);
  expect(search('typerion:ph')).toEqual(both);
  expect(search('cell:')).toEqual([]);
  expect(search('date-fns')).toEqual([]);
});

test('every library node an import lists is one the library resolves', async () => {
  const resolve = createLibraryResolver();
  const listed = searchLibraryNodes(LIBRARY_NODES, 'typerion:');

  expect(listed).toHaveLength(LIBRARY_NODES.length);
  for (const {specifier} of listed) {
    expect((await resolve(specifier)).kind, specifier).not.toBe('missing');
  }
});

test("a library notebook's link previews with its light card, and a set of constants with none", () => {
  const stars = readLibraryPreviewCard({workspace: 'examples', name: 'stars', title: 'Stars'});

  // Platforms that unfurl a link take one picture and never see the reader's theme.
  expect(stars).toEqual({
    path: expect.stringMatching(/\/cards\/examples\/stars\.light\.webp\b/),
    width: 1200,
    height: 630,
    type: 'image/webp',
    alt: 'The opening view of Stars'
  });
  expect(readLibraryPreviewCard({workspace: 'constants', name: 'physics', title: 'Physics'})).toBeUndefined();
  expect(readLibraryPreviewCard({workspace: '@milo', name: 'tides', title: 'Tides'})).toBeUndefined();
});
