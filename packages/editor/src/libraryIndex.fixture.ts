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
        summary: 'A chart as an input, picked from the same way in every chart library and language.',
        preview: {light: computePreview('#f3f4f8', '#2f6fb3'), dark: computePreview('#0c0e14', '#6ba6e0')}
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

/*
 * Helpers.
 */

/** A stand-in preview: a card-shaped picture of one bar, on `surface`, in `ink`. */
function computePreview(surface: string, ink: string): {src: string; srcSet: string} {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="${surface}"/><rect x="200" y="240" width="800" height="150" fill="${ink}"/></svg>`;
  const src = `data:image/svg+xml,${encodeURIComponent(drawing)}`;
  return {src, srcSet: `${src} 1200w`};
}
