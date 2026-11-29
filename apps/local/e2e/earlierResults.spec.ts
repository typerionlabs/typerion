import type {Page} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const GOOD_SOURCE = 'export const mean: number = 110;\nconsole.log(`mean: ${mean} ms`);';
const REPLACEMENT_DELAY_MS = 1200;
const NOTEBOOK = `---
typerion: 1
title: Earlier results
summary: ''
---

\`\`\`ts {#a}
${GOOD_SOURCE}
\`\`\`

\`\`\`ts {#b}
import {mean} from 'cell:a';
export const doubled = mean * 2;
\`\`\`
`;

/*
 * Tests.
 */

test('a type error labels the last good exports and console in Edit and Preview', async ({page}) => {
  await openGoodRun(page);
  await replaceProducerSource(page, GOOD_SOURCE.replace('110', '"wrong"'));
  await page.getByRole('button', {name: 'Run cell a', exact: true}).click();
  await expect(page.getByRole('note', {name: 'Run stopped for cell a'})).toContainText('Fix the type errors');
  const output = page.getByRole('region', {name: 'Output of cell a', exact: true});
  await expect(output).toHaveAccessibleDescription(/.+/);
  await expect(output.getByRole('group', {name: 'Exports', exact: true})).toContainText('110');
  await expect(output).toContainText('mean: 110 ms');
  await expect(page.getByRole('region', {name: 'Output of cell b', exact: true})).toHaveAccessibleDescription(
    /.+/
  );
  await choosePreview(page);
  await expect(output).toHaveAccessibleDescription(/.+/);
});

test('editing a producer labels its unchanged reader until a successful run replaces both results', async ({
  page
}) => {
  await openGoodRun(page);
  const output = page.getByRole('region', {name: 'Output of cell b', exact: true});
  await expect(output).toHaveAccessibleDescription('');
  const before = await output.getByRole('group', {name: 'Exports', exact: true}).boundingBox();
  await replaceProducerSource(page, GOOD_SOURCE.replace('110', '120'));
  await expect(output).toHaveAccessibleDescription('Input cell a changed since this output was made.');
  await expect(output.getByRole('group', {name: 'Exports', exact: true})).toContainText('220');
  expect(await output.getByRole('group', {name: 'Exports', exact: true}).boundingBox()).toEqual(before);
  await page.getByRole('button', {name: 'Run cell a', exact: true}).click();
  await expect(output.getByRole('group', {name: 'Exports', exact: true})).toContainText('240');
  await expect(output).toHaveAccessibleDescription('');
  await expect(page.getByRole('region', {name: 'Output of cell a', exact: true})).toHaveAccessibleDescription(
    ''
  );
  await choosePreview(page);
  await expect(output).toHaveAccessibleDescription('');
});

test('typing and immediately pressing Run labels the previous answer until the current source finishes', async ({
  page
}) => {
  await openGoodRun(page);
  const output = page.getByRole('region', {name: 'Output of cell a', exact: true});
  const cell = page.getByRole('article', {name: 'Cell a', exact: true});
  const replacement = `await new Promise(resolve => setTimeout(resolve, ${REPLACEMENT_DELAY_MS}));\n${GOOD_SOURCE.replace('110', '120')}`;
  await replaceProducerSource(page, replacement);
  await page.getByRole('button', {name: 'Run cell a', exact: true}).click();
  await expect(cell.locator('header [role="status"]')).toHaveAttribute('title', 'Running…');
  await expect(output).toHaveAccessibleDescription('The previous output stays visible while this cell runs.');
  await expect(output).toContainText('mean: 110 ms');
  expect(await output.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('none');
  await expect(output).toContainText('mean: 120 ms');
  await expect(output).toHaveAccessibleDescription('');
});

/*
 * Helpers.
 */

async function openGoodRun(page: Page): Promise<void> {
  await openNotebookText(page, 'earlier.typerion.md', NOTEBOOK);
  await expect(
    page
      .getByRole('article', {name: 'Cell b', exact: true})
      .getByRole('group', {name: 'Exports', exact: true})
  ).toContainText('220', {timeout: 60_000});
  await expect(page.locator('.cm-content[aria-label="Source of cell a"]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** @sideEffect Replaces CodeMirror's document through its native selection and typing. */
async function replaceProducerSource(page: Page, source: string): Promise<void> {
  await page.locator('.cm-content[aria-label="Source of cell a"]').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}
