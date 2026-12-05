import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {INDEX_SECTIONS} from '#/libraryIndex.fixture.ts';
import {LibraryIndex} from '#/LibraryIndex.tsx';
import {PageHeading} from '#/PageHeading.tsx';

/*
 * Tests.
 */

test('each section with cards shows its heading, then its cards, in the order given, and an empty one shows nothing', async () => {
  const screen = await render(<LibraryIndex sections={INDEX_SECTIONS} Script={NoScript} />);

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
  const screen = await render(<LibraryIndex sections={INDEX_SECTIONS} Script={NoScript} />);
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

test("the first row's previews preload at high priority in the shown theme only, sized as the cards draw them", async () => {
  const root = document.documentElement;
  const scripts: string[] = [];
  onTestFinished(() => {
    root.classList.remove('light', 'dark');
    for (const link of document.head.querySelectorAll('link[rel="preload"][as="image"]')) {
      link.remove();
    }
  });
  const screen = await render(
    <LibraryIndex sections={INDEX_SECTIONS} Script={({children}) => void scripts.push(children)} />
  );
  const [script] = scripts;
  if (script === undefined) {
    throw new Error('The index handed its `Script` nothing.');
  }
  const [lightPicture, darkPicture] = screen.container.querySelectorAll('img');

  root.classList.add('dark');
  runInlineScript(script);
  const preloads = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')];
  // The first row holds Charts, with a preview, and TypeScript imports, without one.
  expect(
    preloads.map(link => ({srcSet: link.imageSrcset, sizes: link.imageSizes, priority: link.fetchPriority}))
  ).toEqual([{srcSet: darkPicture?.srcset, sizes: darkPicture?.sizes, priority: 'high'}]);
  expect(lightPicture?.loading).toBe('lazy');
});
test.each([360, 390, 412, 1440])('section headings bind to their own cards at %i px', async width => {
  await page.viewport(width, 900);
  const screen = await render(
    <>
      <PageHeading title="Library" lede="" />
      <LibraryIndex sections={INDEX_SECTIONS} Script={NoScript} />
    </>
  );
  const sections = screen.getByRole('region').elements();
  const previous = sections[0]!.getBoundingClientRect();
  const next = sections[1]!;
  const heading = next.querySelector('h2')!.getBoundingClientRect();
  const cards = next.querySelector('h2')!.nextElementSibling!.getBoundingClientRect();
  const before = Math.round(heading.top - previous.bottom);
  const after = Math.round(cards.top - heading.bottom);
  expect(before).toBeGreaterThanOrEqual(after * 2);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  const sectionHeading = next.querySelector('h2')!;
  const pageTitle = screen.getByRole('heading', {level: 1}).element();
  const cardTitle = next.querySelector('a')!;
  const fontSize = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
  expect(fontSize(pageTitle)).toBeGreaterThan(fontSize(sectionHeading));
  expect(fontSize(sectionHeading)).toBeGreaterThan(fontSize(cardTitle));
});

/*
 * Helpers.
 */

function NoScript() {
  return undefined;
}

/** @sideEffect Runs `source` as the page runs an inline script, then removes it. */
function runInlineScript(source: string): void {
  const script = document.createElement('script');
  script.textContent = source;
  document.body.append(script);
  script.remove();
}
