/*
 * The diagrams example draws its live labels with the values of the cell they read, in Mermaid and in
 * Graphviz, for a reader who never opens the editor.
 */

import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const SVG_IMAGE_PREFIX = 'data:image/svg+xml,';

/** Python and R never start here. The room is for a slow first load of Mermaid and Graphviz. */
const DRAWN_MS = 30_000;

/*
 * Tests.
 */

test('the diagrams example fills its Mermaid and Graphviz labels with live values', async ({page}) => {
  await gotoHydrated(page, '/examples/diagrams');

  // A cell below the fold runs as a reader reaches it.
  await page.getByRole('listitem', {name: 'Cell pipeline'}).scrollIntoViewIfNeeded();
  await expect
    .poll(() => readDrawnText(page), {timeout: DRAWN_MS, message: 'Each Mermaid label shows its count.'})
    .toMatch(/8\s+planets[^]*4\s+with\s+rings[^]*2\s+gas\s+giants[^]*2\s+ice\s+giants/u);
  await page.getByRole('listitem', {name: 'Cell moons', exact: true}).scrollIntoViewIfNeeded();
  await expect
    .poll(() => readDrawnText(page), {timeout: DRAWN_MS, message: 'Each Graphviz label shows its moons.'})
    .toMatch(/Saturn\s+293\s+moons[^]*Neptune\s+16\s+moons/u);
});

/*
 * Helpers.
 */

/** The text of every diagram on the page, in page order. */
async function readDrawnText(page: Page): Promise<string> {
  const sources = await page
    .getByRole('img', {name: /diagram$/})
    .evaluateAll(images => images.map(image => image.getAttribute('src') ?? ''));
  return sources
    .filter(source => source.startsWith(SVG_IMAGE_PREFIX))
    .map(source => decodeURIComponent(source.slice(SVG_IMAGE_PREFIX.length)).replaceAll(/<[^>]+>/gu, ' '))
    .join('\n');
}
