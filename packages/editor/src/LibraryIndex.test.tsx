import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {INDEX_SECTIONS} from '#/libraryIndex.fixture.ts';
import {LibraryIndex} from '#/LibraryIndex.tsx';

/*
 * Tests.
 */

test('each section with cards shows its heading, then its cards, in the order given, and an empty one shows nothing', async () => {
  const screen = await render(<LibraryIndex sections={INDEX_SECTIONS} />);

  const headings = screen.getByRole('heading', {level: 2}).elements();
  expect(headings.map(heading => heading.textContent)).toEqual(['Start here', 'Articles']);
  const start = screen.getByRole('region', {name: 'Start here'});
  expect(
    start
      .getByRole('link')
      .elements()
      .map(link => link.textContent)
  ).toEqual(['Charts', 'TypeScript imports', 'Python imports']);
  await expect
    .element(screen.getByRole('region', {name: 'Articles'}).getByRole('link', {name: 'The colors of stars'}))
    .toHaveAttribute('href', '/examples/stars');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
