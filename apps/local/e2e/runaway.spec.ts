import {setTimeout as wait} from 'node:timers/promises';

import {expect, test} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';

/*
 * Constants.
 */

const RUN_MS = 60_000;
const STUCK_WAIT_MS = 11_000;
const FROZEN_NOTICE = "Its last run never finished, so it didn't run.";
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

test('a notebook whose last visit froze opens without that cell and runs the rest', async ({
  page,
  context
}) => {
  const frozen = NOTEBOOK.replace(
    'function down(n: number): number {\n  return down(n + 1) + 1;\n}\nexport const deep = down(0);',
    'function spin(): Promise<void> {\n  return Promise.resolve().then(spin);\n}\nvoid spin();\nexport const deep = 0;'
  );
  await openNotebookText(page, 'frozen.typerion.md', frozen);
  const url = page.url();
  await page.waitForFunction(() =>
    Object.keys(localStorage).some(key => {
      if (!key.startsWith('typerion:running:')) {
        return false;
      }
      return JSON.parse(localStorage.getItem(key)!).cells.includes('deep');
    })
  );
  await wait(STUCK_WAIT_MS);
  await page.close({runBeforeUnload: false});
  const reopened = await context.newPage();
  await reopened.goto(url);
  const deep = reopened.getByRole('article', {name: 'Cell deep', exact: true});
  await expect(deep).toContainText(FROZEN_NOTICE, {timeout: RUN_MS});
  await expect(deep.getByRole('button', {name: 'Run cell deep', exact: true})).toBeVisible();
  await expect(reopened.getByRole('article', {name: 'Cell after', exact: true})).toContainText(
    /Waiting.*deep/s
  );
  await expect(
    reopened.getByRole('article', {name: 'Cell beside', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
  await choosePreview(reopened);
  await expect(reopened.getByRole('listitem', {name: 'Cell deep', exact: true})).toContainText(FROZEN_NOTICE);
});

test('a stale record is taken once and a pressed Run releases its held cell and readers', async ({page}) => {
  const safe = NOTEBOOK.replace('export const deep = down(0);', 'export const deep = 2;');
  await openNotebookText(page, 'retry.typerion.md', safe);
  await expect(
    page.getByRole('article', {name: 'Cell beside', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
  await page.evaluate(() => {
    localStorage.setItem(
      `typerion:running:${encodeURIComponent(location.pathname)}:gone`,
      JSON.stringify({cells: ['deep'], stamp: 0})
    );
  });
  await page.reload();
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  await expect(deep).toContainText(FROZEN_NOTICE, {timeout: RUN_MS});
  const after = page.getByRole('article', {name: 'Cell after', exact: true});
  await expect(after).toContainText(/Waiting.*deep/s);
  await deep.getByRole('button', {name: 'Run cell deep', exact: true}).click();
  await expect(deep.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  await expect(after.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  await expect(deep).not.toContainText(FROZEN_NOTICE);
  await page.reload();
  await expect(
    page.getByRole('article', {name: 'Cell deep', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
});
