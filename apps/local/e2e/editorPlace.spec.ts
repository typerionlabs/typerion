import * as v from 'valibot';

import {choosePreview, openNotebookText, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type NativePlaceRead = {readonly key: string; readonly value: string};
type PlaceReadWindow = Window & {__editorPlaceRead?: NativePlaceRead};

/*
 * Constants.
 */

const CELL_COUNT = 48;
const DEEP_CELL = 32;
const PHONE_WIDTH = 320;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 900;
const VISIBLE_OFFSET = -40;
const OFFSET_TOLERANCE_PX = 1;
const DEEP_CELL_NAME = `section-${DEEP_CELL}`;
const TARGET_ID = `cell-${DEEP_CELL_NAME}`;
const PLACE_KEY_PREFIX = 'typerion:editor-place:browser:';
const NOTEBOOK = `---
typerion: 1
title: A long notebook
summary: A reload remembers the cell, not the document's old height.
---

${Array.from(
  {length: CELL_COUNT},
  (_, index) => `<!-- cell section-${index} -->
## Section ${index}

This section has its own place in a long notebook.

A reload keeps the same logical cell even before the editors finish mounting.
`
).join('\n')}`;

/*
 * Schemas.
 */

const savedPlaceSchema = v.strictObject({
  cellName: v.string(),
  offset: v.pipe(v.number(), v.finite())
});

/*
 * Tests.
 */

test('a deep reload returns to the same partially visible cell in Edit and Preview', async ({
  page,
  isMobile
}) => {
  await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
  // Native history restoration would hide a missing application restore on an unchanged document.
  await page.addInitScript(() => {
    history.scrollRestoration = 'manual';
  });
  await page.addInitScript(observePlaceRead, PLACE_KEY_PREFIX);
  await openNotebookText(page, 'long-notebook.typerion.md', NOTEBOOK);
  const draftId = new URL(page.url()).pathname.match(/^\/drafts\/([^/]+)/)?.[1];
  if (draftId === undefined) {
    throw new Error('The opened notebook has no draft route.');
  }
  const expectedKey = `${PLACE_KEY_PREFIX}${draftId}`;
  const target = page.locator(`#${TARGET_ID}`);

  for (const mode of ['Edit', 'Preview'] as const) {
    if (mode === 'Preview') {
      await choosePreview(page);
    }
    await expect(target).toContainText(`Section ${DEEP_CELL}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const before = await target.evaluate((cell, offset) => {
      window.scrollTo({
        top: window.scrollY + cell.getBoundingClientRect().top - offset,
        behavior: 'instant'
      });
      return cell.getBoundingClientRect().top;
    }, VISIBLE_OFFSET);
    expect(before).toBeLessThan(0);
    await expect(target).toBeInViewport();

    await page.reload();
    await waitForHydration(page);
    await expect(target).toContainText(`Section ${DEEP_CELL}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const read = await page.evaluate(() => (window as PlaceReadWindow).__editorPlaceRead);
    const saved = readSavedPlace(read, expectedKey);
    expect(saved.cellName).toBe(DEEP_CELL_NAME);
    expect(saved.offset).toBeLessThan(0);
    expect(saved.offset, `${mode} must save the measured offset without pre-reload drift`).toBe(before);
    await expect
      .poll(async () =>
        Math.abs((await target.evaluate(cell => cell.getBoundingClientRect().top)) - saved.offset)
      )
      .toBeLessThanOrEqual(OFFSET_TOLERANCE_PX);
    const after = await target.evaluate(cell => cell.getBoundingClientRect().top);
    await test.info().attach(`${mode}-place`, {
      body: JSON.stringify({
        target: TARGET_ID,
        before,
        saved,
        after,
        preReloadDrift: saved.offset - before,
        width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH
      }),
      contentType: 'application/json'
    });
    await page.screenshot({path: test.info().outputPath(`${mode}-restored-place.png`)});
  }
});

/*
 * Helpers.
 */

function readSavedPlace(read: NativePlaceRead | undefined, expectedKey: string) {
  if (read === undefined || read.key !== expectedKey) {
    throw new Error('The app did not read the opened draft’s saved place.');
  }
  const saved = v.safeParse(savedPlaceSchema, JSON.parse(read.value));
  if (!saved.success) {
    throw new Error('The app read no finite logical cell position.');
  }
  return saved.output;
}

/** @sideEffect Observes the app's own native read without adding a storage read. */
function observePlaceRead(storagePrefix: string): void {
  if (window.top !== window) {
    return;
  }
  const nativeRead = Object.getOwnPropertyDescriptor(Storage.prototype, 'getItem')?.value as
    | Storage['getItem']
    | undefined;
  if (nativeRead === undefined) {
    throw new Error('The browser has no native storage read.');
  }
  const browser = window as PlaceReadWindow;
  Storage.prototype.getItem = function (this: Storage, key): string | null {
    const value = Reflect.apply(nativeRead, this, [key]) as string | null;
    if (typeof key === 'string' && key.startsWith(storagePrefix) && value !== null) {
      browser.__editorPlaceRead = {key, value};
    }
    return value;
  };
}
