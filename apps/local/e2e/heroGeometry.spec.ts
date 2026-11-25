import type {Locator} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const TITLE = 'Phyllotaxis, or why sunflower seeds spiral by the golden angle, seed after seed';
const PHONE_WIDTH = 320;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 900;
const MAX_SHIFT_PX = 0.5;
const BOX_KEYS = ['x', 'y', 'width', 'height'] as const;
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

test('Edit and Preview keep a wrapping title and empty description in place', async ({page, isMobile}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  await openNotebookText(page, 'hero-geometry.typerion.md', NOTEBOOK);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  const description = page.getByRole('textbox', {name: 'Description', exact: true});
  await expect(title).toHaveValue(TITLE);
  const editing = [await readBox(title), await readBox(description)];
  await page.screenshot({path: test.info().outputPath('editing.png')});

  await choosePreview(page);

  const heading = page.getByRole('heading', {level: 1, name: TITLE, exact: true});
  await expect(heading).toBeVisible();
  const reading = [
    await readBox(heading.locator('span').first()),
    await readBox(heading.locator('..').locator('p > span'))
  ];
  for (const [index, box] of reading.entries()) {
    for (const key of BOX_KEYS) {
      expect(
        Math.abs(box[key] - editing[index]![key]),
        `${index === 0 ? 'title' : 'description'} ${key}`
      ).toBeLessThan(MAX_SHIFT_PX);
    }
  }
  await page.screenshot({path: test.info().outputPath('preview.png')});
});

/*
 * Helpers.
 */

/** @sideEffect Reads browser layout. */
async function readBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The heading line has no visible box.');
  }
  return box;
}
