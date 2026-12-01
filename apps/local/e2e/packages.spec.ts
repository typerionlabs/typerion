import {readFile} from 'node:fs/promises';

import {gotoHydrated, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = new URL('../../../packages/library/src/notebooks/packages.typerion.md', import.meta.url);
const RUN_MS = 90_000;
const VISUALS = {cube: 'canvas', axis: '.tick', badge: 'span'};

/*
 * Tests.
 */

test('npm library kinds retain their drawing, CSS, WebAssembly and types', async ({page}, testInfo) => {
  await openNotebookText(page, 'packages.typerion.md', await readFile(NOTEBOOK, 'utf8'));
  const cube = page.frameLocator('iframe[title="View of cell cube"]').locator('canvas');
  await expect(cube).toBeVisible({timeout: RUN_MS});
  expect(await cube.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(100);
  await expect(page.frameLocator('iframe[title="View of cell axis"]').locator('.tick')).toHaveCount(4);
  await expect(page.frameLocator('iframe[title="View of cell badge"]').locator('span')).toHaveCSS(
    'border-top-width',
    '2px'
  );
  await expect(page.getByRole('region', {name: 'Output of cell digest'})).toContainText(
    /digest\s*"[0-9a-f]{64}"/,
    {timeout: RUN_MS}
  );
  const sound = page.getByRole('article', {name: 'Cell sound', exact: true});
  await expect(sound.getByRole('list', {name: 'Type errors'})).toContainText('has no type declarations');
  await expect(sound.getByRole('region', {name: 'Output of cell sound'})).toContainText('coin');
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible();
  for (const [name, selector] of Object.entries(VISUALS)) {
    const frame = page.locator(`iframe[title="View of cell ${name}"]`);
    await frame.scrollIntoViewIfNeeded();
    const content = frame.contentFrame().locator(selector).first();
    await expect(content).toBeVisible();
    await expect
      .poll(() =>
        content.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= innerHeight;
        })
      )
      .toBe(true);
    await page.screenshot({path: testInfo.outputPath(`${name}.png`)});
  }
});

test('the article runs a package without types and never calls its output an earlier one', async ({page}) => {
  await gotoHydrated(page, '/examples/packages');
  const sound = page.getByRole('listitem', {name: 'Cell sound', exact: true});
  await expect(sound.getByRole('list', {name: 'Cell problems'})).toContainText('has no type declarations');
  const output = sound.getByRole('region', {name: 'Output of cell sound'});
  await expect(output).toContainText('coin', {timeout: RUN_MS});
  await expect(output).not.toHaveAccessibleDescription(/previous output/);
});
