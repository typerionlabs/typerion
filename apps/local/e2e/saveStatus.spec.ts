import {writeFile} from 'node:fs/promises';

import type {Page, TestInfo} from '@playwright/test';

import {openNotebookText, openSidebar, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type StatusPaint = {
  readonly at: number;
  readonly title: string;
  readonly time: string;
  readonly words: string;
  readonly timeX: number | undefined;
};
type StatusReading = {readonly cache: string; readonly frames: readonly StatusPaint[]};
type StatusWindow = Window & {
  savePaint: {frames: readonly StatusPaint[]; isStopped: boolean};
  releaseSave?: () => void;
};

/*
 * Constants.
 */

const TITLES = ['Known browser notebook', 'Another browser notebook'] as const;
const NOTEBOOK = `---
typerion: 1
title: ${TITLES[0]}
---

<!-- cell intro -->
Remember this notebook.
`;
const SCRIPT_PATTERN = /\/assets\/.*\.js(?:\?|$)/;
const MAX_DRIFT_PX = 1;
const EDIT_AGE_MS = 22 * 60 * 60 * 1000;
const KEPT_EDITED_TIME = 'edited 22 hours ago';

/*
 * Tests.
 */

test('a browser notebook paints its known edit time with the title before hydration', async ({
  page
}, testInfo) => {
  await page.clock.setFixedTime(new Date(Date.now() - EDIT_AGE_MS));
  const paths: string[] = [];
  for (const title of TITLES) {
    await openNotebookText(page, 'remembered.typerion.md', NOTEBOOK.replace(TITLES[0], title));
    await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
    paths[paths.length] = new URL(page.url()).pathname;
  }
  await page.clock.setFixedTime(new Date());
  await page.addInitScript(sampleStatus);
  const readings = [];
  for (const cache of ['cold', 'warm'] as const) {
    readings[readings.length] = await captureReload(page, testInfo, cache);
  }
  for (const index of [0, 1]) {
    const release = index === 0 ? await holdSave(page) : undefined;
    try {
      if (index === 0) {
        await page.getByRole('textbox', {name: 'Description', exact: true}).fill('An edit before switching');
        await page.getByRole('textbox', {name: 'Description', exact: true}).press('Tab');
        await expect(page.locator('[data-save-state="saving"]')).toBeVisible();
      }
      await page.evaluate(sampleStatus);
      await (await openSidebar(page)).locator(`a[href="${paths[index]}"]`).click();
      await expect(page.locator('[data-page-bar] [data-draft-title]')).toHaveText(TITLES[index]!);
      await settlePaint(page);
    } finally {
      await release?.();
    }
    await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(TITLES[index]!);
    await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
    await settlePaint(page);
    const frames = await finishFrames(page);
    const target = frames.findIndex(frame => frame.title === TITLES[index]);
    expect(target).toBeGreaterThanOrEqual(0);
    expect(frames.slice(target).every(frame => frame.title === TITLES[index])).toBe(true);
    if (index === 0) {
      expect(frames.slice(target).some(frame => frame.words === 'Saving…')).toBe(false);
    }
    readings[readings.length] = {cache: `switch-${index}`, frames: frames.slice(target)};
  }
  const framesPath = testInfo.outputPath('status-frames.json');
  await writeFile(framesPath, JSON.stringify(readings));
  await testInfo.attach('status-frames', {path: framesPath, contentType: 'application/json'});
  expectStatusFrames(readings);
  const release = await holdSave(page);
  try {
    await page.getByRole('textbox', {name: 'Title', exact: true}).fill('Edited browser notebook');
    await page.getByRole('textbox', {name: 'Title', exact: true}).press('Tab');
    await expect(
      page.locator('[data-save-state="saving"]').getByText('Saving…', {exact: true})
    ).toBeVisible();
  } finally {
    await release();
  }
  await expect(page.locator('[data-save-state="saved"]').getByText('Saved', {exact: true})).toBeVisible();
});

/*
 * Helpers.
 */

/** @sideEffect Samples each visible header paint. */
function sampleStatus(): void {
  const state: StatusWindow['savePaint'] = {frames: [], isStopped: false};
  (window as unknown as StatusWindow).savePaint = state;
  const sample = (): void => {
    if (state.isStopped) {
      return;
    }
    const title = document.querySelector('[data-page-bar] [data-draft-title]');
    const time = document.querySelector('[data-page-bar] [data-save-time="shown"]');
    const words = document.querySelector('[data-page-bar] [data-save-state]')?.firstElementChild;
    state.frames = [
      ...state.frames,
      {
        at: performance.now(),
        title: title?.checkVisibility({visibilityProperty: true}) ? title.textContent!.trim() : '',
        time: time?.checkVisibility({visibilityProperty: true}) ? time.textContent!.trim() : '',
        words: words?.checkVisibility({visibilityProperty: true}) ? words.textContent!.trim() : '',
        timeX: time?.checkVisibility({visibilityProperty: true}) ? time.getBoundingClientRect().x : undefined
      }
    ];
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

/** @sideEffect Stops and reads this navigation's frame sampler. */
async function finishFrames(page: Page): Promise<readonly StatusPaint[]> {
  return page.evaluate(() => {
    const state = (window as unknown as StatusWindow).savePaint;
    state.isStopped = true;
    return state.frames;
  });
}

/** @sideEffect Lets two sampled frames reach paint. */
async function settlePaint(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frame = Promise.withResolvers<number>();
    requestAnimationFrame(() => requestAnimationFrame(frame.resolve));
    return frame.promise;
  });
}

/** @sideEffect Holds a real IndexedDB write lock until the returned release runs. */
async function holdSave(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(async () => {
    const opening = Promise.withResolvers<IDBDatabase>();
    const request = indexedDB.open('typerion');
    request.onsuccess = () => opening.resolve(request.result);
    request.onerror = () => opening.reject(request.error);
    const database = await opening.promise;
    const transaction = database.transaction('drafts', 'readwrite');
    const held = {isHeld: true};
    (window as unknown as StatusWindow).releaseSave = () => {
      held.isHeld = false;
    };
    transaction.oncomplete = () => database.close();
    const keepBusy = (): void => {
      if (held.isHeld) {
        transaction.objectStore('drafts').get('').onsuccess = keepBusy;
      }
    };
    keepBusy();
  });
  return async () => {
    await page.evaluate(() => (window as unknown as StatusWindow).releaseSave?.());
  };
}

/** @sideEffect Reloads the page and records its pending and live header. */
async function captureReload(page: Page, testInfo: TestInfo, cache: 'cold' | 'warm'): Promise<StatusReading> {
  const gate = Promise.withResolvers<void>();
  if (cache === 'cold') {
    await page.route(SCRIPT_PATTERN, async route => {
      await gate.promise;
      await route.fallback();
    });
  }
  try {
    await page.reload({waitUntil: 'commit'});
    await expect(page.locator('[data-page-bar] [data-draft-title]')).toHaveText(TITLES[1]);
    await settlePaint(page);
    await page.screenshot({path: testInfo.outputPath(`status-${cache}-pending.png`)});
    const accessible = await page.locator('[data-page-bar]').ariaSnapshot();
    if (cache === 'cold') {
      expect(accessible).not.toMatch(/Saved|Saving/);
    }
    expect(accessible).toContain('edited');
    gate.resolve();
    await waitForHydration(page);
    await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
    await settlePaint(page);
    const frames = await finishFrames(page);
    await page.screenshot({path: testInfo.outputPath(`status-${cache}-ready.png`)});
    return {cache, frames};
  } finally {
    gate.resolve();
    await page.unroute(SCRIPT_PATTERN);
  }
}

function expectStatusFrames(readings: readonly StatusReading[]): void {
  for (const reading of readings) {
    const known = reading.frames.filter(frame => TITLES.includes(frame.title as (typeof TITLES)[number]));
    expect(known.length, reading.cache).toBeGreaterThan(0);
    expect(
      known.filter(frame => !frame.time.includes('edited')),
      reading.cache
    ).toEqual([]);
    if (reading.cache !== 'switch-1') {
      expect(
        known.filter(frame => !frame.time.includes(KEPT_EDITED_TIME)),
        reading.cache
      ).toEqual([]);
    }
    // Compare the save word's arrival, independently of fonts settling in earlier pending frames.
    const firstClaim = known.findIndex(frame => frame.words !== '');
    expect(firstClaim, reading.cache).toBeGreaterThanOrEqual(0);
    const positions = known
      .slice(Math.max(0, firstClaim - 1))
      .map(frame => frame.timeX)
      .filter(value => value !== undefined);
    expect(Math.max(...positions) - Math.min(...positions), reading.cache).toBeLessThanOrEqual(MAX_DRIFT_PX);
  }
}
