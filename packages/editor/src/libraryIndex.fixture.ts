import type {IndexSection} from '#/LibraryIndex.tsx';

/*
 * Constants.
 */

/** A front page of several sections, one card alone in its row and one description long enough to clamp. */
export const INDEX_SECTIONS: readonly IndexSection[] = [
  {
    heading: 'Start here',
    cards: [
      {
        href: '/examples/charts',
        title: 'Charts',
        summary: 'A chart as an input, picked from the same way in every chart library and language.'
      },
      {
        href: '/examples/typescript-imports',
        title: 'TypeScript imports',
        summary: 'Every module a TypeScript cell can import, with an example of each.'
      },
      {
        href: '/examples/python-imports',
        title: 'Python imports',
        summary: 'Every module a Python cell can import, with an example of each.'
      }
    ]
  },
  {
    heading: 'Articles',
    cards: [
      {
        href: '/examples/stars',
        title: 'The colors of stars',
        summary:
          "Light from heat, and why a star's color is its temperature: a blackbody's spectrum, Wien's law and the Planck curve, drawn for every class of star from the hottest blue giants to the coolest red dwarfs, with the catalog's own measurements beside each."
      }
    ]
  },
  {heading: 'Web', cards: []}
];
