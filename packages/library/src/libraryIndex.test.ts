import {readFile} from 'node:fs/promises';

import {expect, test} from 'vitest';

import {createLibraryResolver} from '#/bindings.ts';
import {
  computeIndexSections,
  computePreviewCardMeta,
  readLibraryPreviewCard,
  searchLibraryNodes
} from '#/libraryIndex.ts';
import {LIBRARY_NODES} from '#/notebookCatalog.ts';

/*
 * Constants.
 */

const CARDS = new URL('./cards/', import.meta.url);

const ORIGIN = 'https://typerion.example';

/** An extended WebP's header holds its canvas width and height, less one, as 24-bit little-endian. */
const WEBP_WIDTH_OFFSET = 24;
const WEBP_HEIGHT_OFFSET = 27;
const WEBP_SIZE_BYTES = 3;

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
    {
      heading: 'Articles',
      cards: [
        {
          href: '/examples/stars',
          title: 'Stars',
          summary: 'Heat.',
          // A notebook's card shows its preview, shot in each theme.
          preview: {
            light: {
              src: expect.stringMatching(/\/cards\/examples\/stars\.light\.webp\b/),
              srcSet: expect.stringMatching(/stars\.light\.narrow\.webp 640w, .*stars\.light\.webp\S* 1200w$/)
            },
            dark: {
              src: expect.stringMatching(/\/cards\/examples\/stars\.dark\.webp\b/),
              srcSet: expect.stringMatching(/stars\.dark\.narrow\.webp 640w, .*stars\.dark\.webp\S* 1200w$/)
            }
          }
        }
      ]
    },
    {
      heading: 'Libraries',
      cards: [
        {href: '/math/constants', title: 'Math', summary: 'Pi.', preview: undefined},
        {href: '/physics/constants', title: 'Physics', summary: 'c.', preview: undefined}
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
  expect(readLibraryPreviewCard({workspace: 'physics', name: 'constants', title: 'Physics'})).toBeUndefined();
  expect(readLibraryPreviewCard({workspace: '@milo', name: 'tides', title: 'Tides'})).toBeUndefined();
});

// A missing card is a broken preview, found only once a link is shared, so it fails here instead: run
// `bun run cards:write` after adding a notebook.
test('every library notebook previews with a card of the size its head names', async () => {
  for (const node of LIBRARY_NODES.filter(entry => entry.kind === 'notebook')) {
    const card = readLibraryPreviewCard(node);
    const address = `${node.workspace}/${node.name}`;

    expect(card, address).toBeDefined();
    const file = await readFile(new URL(`${address}.light.webp`, CARDS));
    expect(
      {
        width: file.readUIntLE(WEBP_WIDTH_OFFSET, WEBP_SIZE_BYTES) + 1,
        height: file.readUIntLE(WEBP_HEIGHT_OFFSET, WEBP_SIZE_BYTES) + 1
      },
      address
    ).toEqual({width: card?.width, height: card?.height});
  }
});

test("a card's head tags name it at an absolute address, and no card or no origin leaves the tags out", () => {
  const card = {
    path: '/assets/stars.light-abc.webp',
    width: 1200,
    height: 630,
    type: 'image/webp',
    alt: 'The opening view of Stars'
  } as const;

  expect(computePreviewCardMeta(card, ORIGIN)).toEqual([
    {property: 'og:image', content: `${ORIGIN}/assets/stars.light-abc.webp`},
    {property: 'og:image:width', content: '1200'},
    {property: 'og:image:height', content: '630'},
    {property: 'og:image:type', content: 'image/webp'},
    {property: 'og:image:alt', content: 'The opening view of Stars'},
    {name: 'twitter:card', content: 'summary_large_image'}
  ]);
  expect(computePreviewCardMeta(undefined, ORIGIN)).toEqual([]);
  expect(computePreviewCardMeta(card, undefined)).toEqual([]);
});
