import type {Page} from '@playwright/test';

import {gotoHydrated, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const FILE_NAME = 'stars-beside-python.typerion.md';

/** Pyodide and webR each load on a cell's first run, which takes far longer than a JavaScript cell. */
const NATIVE_RUN_MS = 150_000;

const NATIVE_TEST_MS = 240_000;

const NOTEBOOK_TEXT = `---
typerion: 1
title: Stars beside Python and R
---

\`\`\`ts {#count}
import {stars} from 'typerion:examples/stars';
export const known = stars.length > 0;
\`\`\`

\`\`\`python {#catalog}
from typerion.examples.stars import stars
listed = len(stars) > 0
__all__ = ['listed']
\`\`\`

\`\`\`python {#base}
base = 20
__all__ = ['base']
\`\`\`

\`\`\`python {#derived}
from cell.base import base
total = base + 1
__all__ = ['total']
\`\`\`

\`\`\`r {#plot}
#' @export
scaled <- 3
\`\`\`
`;

const CONSTANTS_NOTEBOOK = `---
typerion: 1
title: Constants in Python and R
---

\`\`\`python {#constants}
from typerion.constants.astronomy import ASTRONOMICAL_UNIT
from typerion.constants.physics import STEFAN_BOLTZMANN_CONSTANT
au = ASTRONOMICAL_UNIT
sigma = STEFAN_BOLTZMANN_CONSTANT
__all__ = ['au', 'sigma']
\`\`\`

\`\`\`r {#ratio}
#' @export
phi <- typerion.constants.math::GOLDEN_RATIO
\`\`\`
`;

const DEFINITIONS_NOTEBOOK = `---
typerion: 1
title: Definitions elsewhere
---

\`\`\`ts {#glow}
import {computeGlowColor} from 'typerion:examples/stars';
export const warm = computeGlowColor(3000);
\`\`\`

\`\`\`python {#zone}
from typerion.examples.exoplanets import warm_distance_au
from typerion.examples.stars import measuredByName
earth = warm_distance_au(1.0, 288.0)
rigel = measuredByName['Rigel']
__all__ = ['earth', 'rigel']
\`\`\`
`;

/** A definition's tab opens once the checker answers, which for Python waits on its checker loading. */
const DEFINITION_MS = 120_000;

/*
 * Tests.
 */

test('a draft that imports examples/stars runs its Python and R cells beside the import, and reads it from Python too', async ({
  page
}, testInfo) => {
  test.setTimeout(NATIVE_TEST_MS);
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: FILE_NAME,
      mimeType: 'text/markdown',
      buffer: Buffer.from(NOTEBOOK_TEXT)
    });
  // A draft runs as it opens, so its cells finish with no press.
  await expect(readExports(page, 'count')).toContainText('true', {timeout: NATIVE_RUN_MS});
  await expect(readExports(page, 'derived')).toContainText('21', {timeout: NATIVE_RUN_MS});
  await expect(readExports(page, 'catalog')).toContainText('true', {timeout: NATIVE_RUN_MS});
  await expect(readExports(page, 'plot')).toContainText('3', {timeout: NATIVE_RUN_MS});
  await page.screenshot({path: testInfo.outputPath('ran.png'), fullPage: true});
});

test('TypeScript imports a Python export written after semicolons', async ({page}) => {
  test.setTimeout(NATIVE_TEST_MS);
  await openNotebookText(
    page,
    'one-line-python.typerion.md',
    `---
typerion: 1
---
\`\`\`ts {#a}
export const a = 1;
\`\`\`
\`\`\`python {#b}
from cell.a import a; b: int = a + 1; __all__ = ['b']
\`\`\`
\`\`\`ts {#x}
import {b} from 'cell:b'; export const x = b * 2;
\`\`\`
`
  );
  await expect(readExports(page, 'b')).toContainText('2', {timeout: NATIVE_RUN_MS});
  await expect(readExports(page, 'x')).toContainText('4', {timeout: NATIVE_RUN_MS});
  await expect(page.getByRole('status').filter({has: page.getByText(/^No type errors/)})).toBeVisible();
});

test('Python and R read the library astronomy, physics and math constants', async ({page}, testInfo) => {
  test.setTimeout(NATIVE_TEST_MS);
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'native-constants.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(CONSTANTS_NOTEBOOK)
    });
  await expect(readExports(page, 'constants')).toContainText('149597870700', {timeout: NATIVE_RUN_MS});
  await expect(readExports(page, 'constants')).toContainText('5.670374419 × 10⁻⁸');
  await expect(readExports(page, 'ratio')).toContainText('1.618033988749895', {timeout: NATIVE_RUN_MS});
  await page.screenshot({path: testInfo.outputPath('constants.png'), fullPage: true});
});

test('a TypeScript import runs a Python library notebook with its bundled data', async ({page}) => {
  test.setTimeout(NATIVE_TEST_MS);
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'imported-planets.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(`---
typerion: 1
---

\`\`\`ts {#planets}
import {systems} from 'typerion:examples/exoplanets';
export const trappist = systems.find(system => system.host === 'TRAPPIST-1')?.planets.length;
\`\`\`
`)
    });
  await expect(readExports(page, 'planets')).toContainText('7', {timeout: NATIVE_RUN_MS});
});

test('goes to an imported definition in a new tab, at the line that defines it, in the article', async ({
  page
}) => {
  test.setTimeout(NATIVE_TEST_MS);
  await openNotebookText(page, 'definitions.typerion.md', DEFINITIONS_NOTEBOOK);
  const importer = page.url();

  // The function sits in a cell the article hides: its code shows, with the line marked and focused.
  const stars = await openDefinitionFrom(page, 'glow', 'export const warm', 'export const warm = '.length);
  await stars.waitForURL(/\/examples\/stars#cell-light$/);
  await expectDefinitionShown(stars, 'light', 'export function computeGlowColor');
  await expect(stars.locator('li[aria-label="Cell light"] pre')).toBeFocused();
  expect(page.url()).toBe(importer);

  // The address now names the cell alone, so a reload marks nothing again, and the hidden cell stays hidden.
  await stars.reload();
  await expect(stars).toHaveURL(/\/examples\/stars#cell-light$/);
  await expect(stars.getByRole('heading', {level: 1})).toBeVisible();
  await expect(stars.locator('[data-marked-line]')).toHaveCount(0);
  await expect(stars.locator('li[aria-label="Cell light"] pre')).toHaveCount(0);
});

test('goes from a Python cell to the definition it imports from another notebook', async ({page}) => {
  test.setTimeout(NATIVE_TEST_MS);
  await openNotebookText(page, 'definitions.typerion.md', DEFINITIONS_NOTEBOOK);

  // A Python notebook's exports reach Python as written, so the notebook marks the cell that defines it.
  const exoplanets = await openDefinitionFrom(page, 'zone', 'earth = ', 'earth = '.length);
  await exoplanets.waitForURL(/\/examples\/exoplanets#cell-zone$/);
  await expectDefinitionShown(exoplanets, 'zone', 'def warm_distance_au');

  // A TypeScript notebook renames a data cell's rows in its exports cell, so the data cell is marked.
  const stars = await openDefinitionFrom(page, 'zone', 'rigel = ', 'rigel = '.length);
  await stars.waitForURL(/\/examples\/stars#cell-measured$/);
  await expectDefinitionShown(stars, 'measured', 'name');
});

/*
 * Helpers.
 */

/**
 * Presses F12 at `column` of the cell's line that reads `line`, again until a tab opens on a notebook,
 * since the checker may still be loading, and returns the tab.
 */
async function openDefinitionFrom(page: Page, cellName: string, line: string, column: number): Promise<Page> {
  const source = page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  const tabs: Page[] = [];
  await expect(async () => {
    await source.locator('.cm-line').filter({hasText: line}).click();
    await page.keyboard.press('Home');
    for (const _ of Array.from({length: column + 1})) {
      await page.keyboard.press('ArrowRight');
    }
    const opening = page.context().waitForEvent('page', {timeout: 5_000});
    await page.keyboard.press('F12');
    // The tab opens at once, and closes again when the checker has no definition to give yet.
    const tab = await opening;
    await tab.waitForURL(/\/examples\//, {timeout: 15_000});
    tabs.push(tab);
  }).toPass({timeout: DEFINITION_MS});
  const [tab] = tabs.slice(-1);
  if (tab === undefined) {
    throw new Error(`F12 in cell ${cellName} opened no tab.`);
  }
  return tab;
}

/** The cell a definition's link lands on is in view, with its code shown and the definition's line marked. */
async function expectDefinitionShown(page: Page, cellName: string, lineText: string): Promise<void> {
  const section = page.locator(`li[aria-label="Cell ${cellName}"]`);
  await expect(section).toBeInViewport({timeout: DEFINITION_MS});
  const mark = section.locator('[data-marked-line]');
  await expect(mark).toBeAttached();
  const line = Number(await mark.getAttribute('data-marked-line'));
  const code = (await section.locator('pre code').first().textContent()) ?? '';
  expect(code.split('\n')[line - 1]).toContain(lineText);
}

function readExports(page: Page, cellName: string) {
  return page.getByRole('article', {name: `Cell ${cellName}`}).getByRole('group', {name: 'Exports'});
}
