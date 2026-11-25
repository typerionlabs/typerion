import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** Long enough for Python's checker to load and answer, as on a first open. */
const PYTHON_READY_MS = 120_000;

const NOTEBOOK = `---
typerion: 1
title: Readers
summary: A Python name read from TypeScript and R.
---

\`\`\`py {#source}
users = [1, 2]
__all__ = ['users']
\`\`\`

\`\`\`ts {#use}
import {users} from 'cell:source';
console.log(users);
\`\`\`

\`\`\`r {#reader}
n <- length(cell.source::users)
m <- cell.source::users
\`\`\`
`;

/*
 * Tests.
 */

test("lists each R cell that reads a shared Python name once, and says R's uses aren't followed", async ({
  page
}) => {
  test.setTimeout(PYTHON_READY_MS + 60_000);
  await openReaders(page);

  // From the hover's button, as a touch screen reaches it.
  // `console.log(` is 12 characters, so one more puts the cursor inside `users`.
  await placeCursor(page, 'use', 'console.log(users);', 13);
  // Off the word, so the pointer's own hover never opens and gives way to the cursor's.
  await page.mouse.move(5, 5);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('ControlOrMeta+i');
  const findReferences = page.getByRole('button', {name: 'Find references'});
  await expect(findReferences).toBeInViewport();
  await findReferences.click();

  const list = page.getByRole('dialog', {name: /references to users$/});
  await expect(list.getByRole('button', {name: /^source, line 1/})).toBeVisible({timeout: PYTHON_READY_MS});
  await expect(list.getByRole('button', {name: /^use, line/})).toHaveCount(2);
  await expect(list.getByRole('button', {name: /^reader, R cell, line 1/})).toHaveCount(1);
  await expect(list).toContainText('An R cell is listed once');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
});

test('a rename from the TypeScript reader names the R cell that keeps it from going through, in plain words', async ({
  page
}) => {
  test.setTimeout(PYTHON_READY_MS + 60_000);
  await openReaders(page);

  // `console.log(` is 12 characters, so one more puts the cursor inside `users`.
  await placeCursor(page, 'use', 'console.log(users);', 13);
  await page.keyboard.press('F2');
  const field = page.locator('.cm-typerion-rename input');
  await field.fill('people');
  await field.press('Enter');

  await expect(page.locator('.cm-typerion-rename p')).toHaveText(
    "The R cell reader reads this name in a way a rename can't follow. Change it in that cell by hand first, then rename it here.",
    {timeout: PYTHON_READY_MS}
  );
});

/*
 * Helpers.
 */

/**
 * Puts the cursor `column` characters into the cell's line that reads `line`. CodeMirror splits a line
 * into token spans, so a word isn't found by its text alone.
 * @sideEffect Focuses the cell's editor.
 */
async function placeCursor(page: Page, cellName: string, line: string, column: number): Promise<void> {
  const source = page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  await source.locator('.cm-line').filter({hasText: line}).click();
  await page.keyboard.press('Home');
  for (const _ of Array.from({length: column})) {
    await page.keyboard.press('ArrowRight');
  }
}

/** @sideEffect Opens the readers notebook as a draft and waits for its check. */
async function openReaders(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('main').getByText('Open…', {exact: true}).click();
  const picker = await choosing;
  await picker.setFiles({
    name: 'readers.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK)
  });
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: PYTHON_READY_MS
  });
}
