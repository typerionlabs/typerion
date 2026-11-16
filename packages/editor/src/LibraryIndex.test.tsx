import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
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

test("a card's preview shows in the page's theme, and the other theme's stays out of sight", async () => {
  const root = document.documentElement;
  onTestFinished(() => root.classList.remove('light', 'dark'));
  const screen = await render(<LibraryIndex sections={INDEX_SECTIONS} />);
  const [light, dark] = screen.container.querySelectorAll('img');
  if (light === undefined || dark === undefined) {
    throw new Error('The card with a preview drew no pictures.');
  }

  root.classList.add('light');
  expect([getComputedStyle(light).display, getComputedStyle(dark).display]).toEqual(['block', 'none']);

  root.classList.replace('light', 'dark');
  expect([getComputedStyle(light).display, getComputedStyle(dark).display]).toEqual(['none', 'block']);
  // The picture is decorative: its card's title names it.
  expect(dark.alt).toBe('');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
