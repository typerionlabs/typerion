import {expect, test} from 'vitest';

import {computeIndexSections} from '#/lib/localHost.ts';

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
