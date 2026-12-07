import type {Locator, Page} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const TITLE = 'Phyllotaxis, or why sunflower seeds spiral by the golden angle, seed after seed';
const SUMMARY = "Three kinds of R package a cell can load from webR's build of CRAN, from small to missing.";
const PHONE_WIDTH = 320;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 900;
const MAX_SHIFT_PX = 0.5;
const MAX_EDGE_PX = 1;
const NOTEBOOK = `---
typerion: 1
title: "${TITLE}"
summary: ""
---

<!-- cell introduction -->
A notebook with an empty description keeps its heading in place.
`;

/*
 * Tests.
 */

test('Preview uses the published heading and first-cell gap without an empty description', async ({
  page,
  isMobile
}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  await openNotebookText(page, 'hero-geometry.typerion.md', NOTEBOOK);
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(TITLE);
  await choosePreview(page);
  await expect(page.locator('[data-draft-cells] article > ol[aria-label="Notebook cells"]')).toBeVisible();
  await expect(page.locator('[data-draft-cells] > [aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator('[data-draft-cells] p[role="status"]')).toHaveCount(0);
  await expect(page.locator('main h1 + p')).toHaveCount(0);
  const previewGap = await readFirstCellGap(page);
  await page.goto('/examples/phyllotaxis');
  await expect(page.getByRole('list', {name: 'Notebook cells', exact: true})).toBeVisible();
  expect(Math.abs(previewGap - (await readFirstCellGap(page)))).toBeLessThan(MAX_SHIFT_PX);
});

for (const outcome of ['clean', 'errors'] as const) {
  test(`Preview omits ${outcome} check feedback and restores it in Edit at desktop and phone widths`, async ({
    page
  }) => {
    for (const width of [DESKTOP_WIDTH, 390]) {
      await page.setViewportSize({width, height: VIEWPORT_HEIGHT});
      const source =
        outcome === 'clean' ? 'export const value = 1;' : 'export const value: number = "wrong";';
      await openNotebookText(
        page,
        'preview-status.typerion.md',
        `${NOTEBOOK}\n\`\`\`ts {#value read="code"}\n${source}\n\`\`\`\n`
      );
      const status = page.locator('[data-draft-cells] p[role="status"]');
      await expect(status).toContainText(outcome === 'clean' ? 'No type errors' : '1 type error');
      const settled = await status.textContent();
      await choosePreview(page);
      await expect(
        page.locator('[data-draft-cells] article > ol[aria-label="Notebook cells"]')
      ).toBeVisible();
      await expect(page.locator('[data-draft-cells] > [aria-busy="true"]')).toHaveCount(0);
      await expect(status).toHaveCount(0);
      const edit = page.getByRole('radio', {name: 'Edit', exact: true});
      if (await edit.isVisible()) {
        await edit.click();
      } else {
        await page.getByRole('button', {name: 'More actions', exact: true}).click();
        await page.getByRole('menuitemradio', {name: 'Edit', exact: true}).click();
      }
      await expect(status).toHaveText(settled!);
      if (outcome === 'errors') {
        await expect(page.getByRole('list', {name: 'Type errors'})).toBeVisible();
      }
    }
  });
}

test('a draft description uses the cell column in Edit, keeps its lines in Preview and after reload', async ({
  page
}) => {
  await openNotebookText(
    page,
    'description-geometry.typerion.md',
    NOTEBOOK.replace('summary: ""', `summary: "${SUMMARY}"`)
  );
  const description = page.getByRole('textbox', {name: 'Description', exact: true});
  await expect(description).toHaveValue(SUMMARY);
  await page.evaluate(() => document.fonts.ready);
  const paragraph = description.locator('xpath=ancestor::p');
  const column = paragraph.locator('..');
  expect((await paragraph.boundingBox())!.width).toBe((await column.boundingBox())!.width);
  const editing = await readBox(description);
  await choosePreview(page);
  await expect(page.locator('[data-draft-cells] article > ol[aria-label="Notebook cells"]')).toBeVisible();
  await expect(page.locator('[data-draft-cells] [aria-busy="true"]')).toHaveCount(0);
  const preview = await readBox(page.locator('main h1 + p > span'));
  // Preview sets the description in the prose column, starting where the first paragraph does, and
  // wraps it to the prose measure.
  expect(preview.y).toBe(editing.y);
  const prose = page.locator('[data-draft-cells] [data-text-prose] p').first();
  expect(
    Math.abs((await readTextLeft(page.locator('main h1 + p'))) - (await readTextLeft(prose)))
  ).toBeLessThanOrEqual(MAX_EDGE_PX);
  await page.reload();
  await expect(description).toHaveValue(SUMMARY);
  expect((await paragraph.boundingBox())!.width).toBe((await column.boundingBox())!.width);
  expect((await readBox(description)).width).toBe(editing.width);
});

/*
 * Helpers.
 */

/** @sideEffect Measures the reader's opening layout. */
async function readFirstCellGap(page: Page): Promise<number> {
  const heading = await readBox(page.locator('main h1').locator('xpath=ancestor::header[1]'));
  const firstCell = await readBox(
    page.getByRole('list', {name: 'Notebook cells', exact: true}).getByRole('listitem').first()
  );
  return firstCell.y - heading.y - heading.height;
}

/** @sideEffect Reads where an element's first line of text starts. */
async function readTextLeft(locator: Locator): Promise<number> {
  return locator.evaluate(element => {
    const text = document
      .createTreeWalker(element, NodeFilter.SHOW_TEXT, {
        acceptNode: node =>
          (node.textContent ?? '').trim() === '' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT
      })
      .nextNode();
    if (text === null) {
      throw new Error('The element has no text to measure.');
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    return range.getBoundingClientRect().left;
  });
}

/** @sideEffect Reads browser layout. */
async function readBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The heading line has no visible box.');
  }
  return box;
}
