import {expect, test} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const RUN_MS = 60_000;
const NOTEBOOK = `---
typerion: 1
title: Runaway
---

\`\`\`ts {#deep}
function down(n: number): number {
  return down(n + 1) + 1;
}
export const deep = down(0);
\`\`\`

\`\`\`ts {#after}
import {deep} from 'cell:deep';

export const after = deep;
\`\`\`

\`\`\`ts {#beside}
export const beside = 7;
\`\`\`
`;

/*
 * Tests.
 */

test('a cell that overflows its stack fails on its own, skips what reads it, and leaves the rest', async ({
  page
}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openNotebookText(page, 'runaway.typerion.md', NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell after', exact: true}).click();
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  const after = page.getByRole('article', {name: 'Cell after', exact: true});
  await expect(deep).toContainText(/Maximum call stack|too much recursion/, {timeout: RUN_MS});
  await expect(after).toContainText(/Skipped because\s*(cell )?deep\s*did not finish/);
  await expect(after.locator('header [role="status"][title]')).not.toHaveAttribute('title', /^Ran in/);
  // The runtime survived the overflow: a cell that reads neither still runs.
  await page.getByRole('button', {name: 'Run cell beside', exact: true}).click();
  const beside = page.getByRole('article', {name: 'Cell beside', exact: true});
  await expect(beside.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  expect(errors).toEqual([]);
});
