import {expect, test} from 'vitest';

import {createLibraryResolver} from '#/bindings.ts';
import {computeIndexSections, searchLibraryNodes} from '#/libraryIndex.ts';
import {LIBRARY_NODES} from '#/notebookCatalog.ts';

/*
 * Tests.
 */

test("each library node is a card at its own address, under its section's heading, in the library's order", () => {
  const sections = computeIndexSections(
    [
      {section: 'articles', heading: 'Articles'},
      {section: 'libraries', heading: 'Libraries'}
    ],
    [
      {
        kind: 'constants',
        workspace: 'math',
        name: 'constants',
        section: 'libraries',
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
        workspace: 'physics',
        name: 'constants',
        section: 'libraries',
        title: 'Physics',
        summary: 'c.'
      }
    ]
  );

  expect(sections).toEqual([
    {heading: 'Articles', cards: [{href: '/examples/stars', title: 'Stars', summary: 'Heat.'}]},
    {
      heading: 'Libraries',
      cards: [
        {href: '/math/constants', title: 'Math', summary: 'Pi.'},
        {href: '/physics/constants', title: 'Physics', summary: 'c.'}
      ]
    }
  ]);
});

test("an import being typed lists the library by the PoC's rule, so scattered letters still find a node", () => {
  const nodes = LIBRARY_NODES.filter(
    node => (node.workspace === 'examples' && node.name === 'stars') || node.workspace === 'physics'
  );
  const search = (query: string) => searchLibraryNodes(nodes, query).map(entry => entry.specifier);
  const both = ['typerion:examples/stars', 'typerion:physics/constants'];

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
