import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const TEXT = `---
typerion: 1
title: A sample
summary: A notebook to recover.
---

\`\`\`ts {#sample}
export const answer = 42;
\`\`\`
`;

/*
 * Tests.
 */

test('an edit becomes a version, preview leaves the draft safe, and two restores recover both states', async ({
  page
}) => {
  await openNotebookText(page, 'sample.typerion.md', TEXT);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  await expect(title).toBeVisible();
  await title.fill('A larger sample');
  await title.press('Tab');
  const notebookId = new URL(page.url()).pathname.split('/')[2]!;
  await expect.poll(() => readSavedTitle(page, notebookId)).toBe('A larger sample');
  await openHistory(page);
  const panel = page
    .getByRole('region', {name: 'History', exact: true})
    .or(page.getByRole('dialog', {name: 'History', exact: true}));
  await expect(panel.getByRole('button', {name: /^Version,/})).toHaveCount(1);
  await panel
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  const preview = panel.getByRole('region', {name: 'Version preview'});
  await expect(preview.getByRole('heading', {name: 'A sample', exact: true})).toBeVisible();
  await expect(preview.locator('iframe, textarea, [contenteditable=true]')).toHaveCount(0);
  expect(await readSavedTitle(page, notebookId)).toBe('A larger sample');
  await panel.getByRole('button', {name: 'Restore this version'}).click();
  await expect(panel.getByRole('button', {name: /Version,.*restored/i})).toBeVisible();
  expect(await readSavedTitle(page, notebookId)).toBe('A sample');
  await panel
    .getByRole('button', {name: /^Version,/})
    .nth(1)
    .click();
  await expect(preview.getByRole('heading', {name: 'A larger sample', exact: true})).toBeVisible();
  await panel.getByRole('button', {name: 'Restore this version'}).click();
  await expect.poll(() => readSavedTitle(page, notebookId)).toBe('A larger sample');
  await panel.getByRole('button', {name: 'Close history'}).click();
  await expect(title).toHaveText('A larger sample');
});

/*
 * Helpers.
 */

/** @sideEffect Opens History through the same header overflow as the other notebook tools. */
async function openHistory(page: Page): Promise<void> {
  const trigger = page.getByRole('button', {name: 'History', exact: true});
  if (await trigger.isVisible()) {
    await trigger.click();
    return;
  }
  await page.getByRole('button', {name: 'More actions', exact: true}).click();
  await page.getByRole('menuitem', {name: 'History', exact: true}).click();
}

/** @sideEffect Reads the committed draft, rather than waiting on a status that was already Saved. */
async function readSavedTitle(page: Page, notebookId: string): Promise<string | undefined> {
  return page.evaluate(async id => {
    const opening = indexedDB.open('typerion');
    const opened = Promise.withResolvers<IDBDatabase>();
    opening.onsuccess = () => opened.resolve(opening.result);
    opening.onerror = () => opened.reject(opening.error);
    const database = await opened.promise;
    try {
      const request = database.transaction('drafts').objectStore('drafts').get(id);
      const read = Promise.withResolvers<string | undefined>();
      request.onsuccess = () => read.resolve((request.result as {title: string} | undefined)?.title);
      request.onerror = () => read.reject(request.error);
      return await read.promise;
    } finally {
      database.close();
    }
  }, notebookId);
}
