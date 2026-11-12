import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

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

/*
 * Tests.
 */

test('a draft that imports examples/stars runs its Python and R cells beside the import, and reads it from Python too', async ({
  page
}, testInfo) => {
  test.setTimeout(NATIVE_TEST_MS);
  await gotoHydrated(page, '/');
  await page
    .getByLabel('Open notebook', {exact: true})
    .and(page.locator('input'))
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

/*
 * Helpers.
 */

function readExports(page: Page, cellName: string) {
  return page.getByRole('article', {name: `Cell ${cellName}`}).getByRole('group', {name: 'Exports'});
}
