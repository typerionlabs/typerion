import {readFile} from 'node:fs/promises';

import type {Page} from '@playwright/test';

import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const CANVAS = 'iframe[title="View of cell drawing"]';
const READY_MS = 60_000;
const SETTLED_FRAMES = 12;

/*
 * Tests.
 */

test('the reader keeps its complete drawing until Play, then pauses on a second press', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/examples/epicycles');
  const picture = page.locator('[data-view-cell="drawing"] img');
  await expect(picture).toBeVisible();
  await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
  // The box the picture's captures are cropped to.
  const box = await picture.locator('..').boundingBox();
  await picture.scrollIntoViewIfNeeded();
  await page.evaluate(async count => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
  }, SETTLED_FRAMES);
  await expect(picture).toBeVisible();
  await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
  const speech = await page.evaluateHandle(() => {
    const messages = new Set<string>();
    new MutationObserver(() => {
      for (const log of document.querySelectorAll('[role="log"][aria-live="polite"]')) {
        if (log.textContent) {
          messages.add(log.textContent);
        }
      }
    }).observe(document.body, {childList: true, subtree: true});
    return messages;
  });
  await page.getByRole('button', {name: 'Play clock', exact: true}).click();
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
  await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 12 circles/, {timeout: READY_MS});
  const first = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await expect
    .poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
    .not.toBe(first);
  await page.getByRole('button', {name: 'Pause clock', exact: true}).click();
  await settleFrames(page);
  const paused = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await settleFrames(page);
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).toBe(paused);
  const liveBox = await page.locator(CANVAS).boundingBox();
  expect(liveBox?.width).toBeCloseTo(box!.width, 0);
  expect(liveBox?.height).toBeCloseTo(box!.height, 0);
  expect(
    await speech.evaluate(messages =>
      [...messages].filter(message => message.includes('changed since this output was made.'))
    )
  ).toEqual([]);
});

test('the editor opens with the complete drawing and waits for Play', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'epicycles.typerion.md',
      mimeType: 'text/markdown',
      buffer: await readFile(
        new URL('../../../packages/library/src/notebooks/epicycles.typerion.md', import.meta.url)
      )
    });
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
  await expect(canvas).toHaveAttribute('aria-valuenow', '100', {timeout: READY_MS});
  await settleFrames(page);
  await expect(canvas).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('button', {name: 'Play clock', exact: true}).click();
  await expect(canvas).not.toHaveAttribute('aria-valuenow', '100');
});

test('a first edit during control startup keeps the latest circles value', async ({page}) => {
  const startup = Promise.withResolvers<void>();
  const request = {hasStarted: false};
  await page.route(/\/runtime\.html(?:\?|$)/, async route => {
    request.hasStarted = true;
    await startup.promise;
    await route.continue();
  });
  try {
    await page.goto('/examples/epicycles');
    await page.locator('[data-view-cell="drawing"] img').scrollIntoViewIfNeeded();
    await page.getByRole('slider', {name: 'Circles', exact: true}).focus();
    await expect.poll(() => request.hasStarted).toBe(true);
    const circles = page.getByRole('textbox', {name: 'Circles, typed', exact: true});
    await circles.fill('25');
    await circles.press('Enter');
    await expect(circles).toHaveValue('25');
    startup.resolve();
    await page.locator(CANVAS).scrollIntoViewIfNeeded();
    const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
    await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 25 circles/, {timeout: READY_MS});
    await expect(circles).toHaveValue('25');
  } finally {
    startup.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

test('a TypeScript-only clock changes canvas pixels without intent', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/examples/orbits');
  const frame = page.locator('iframe[title="View of cell orbit"]');
  await frame.scrollIntoViewIfNeeded();
  const canvas = page.frameLocator('iframe[title="View of cell orbit"]').locator('canvas');
  await expect(canvas).toBeVisible({timeout: READY_MS});
  const first = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await expect
    .poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
    .not.toBe(first);
});

test('reduced motion keeps the complete mark, while the slider and keyboard redraw it', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/examples/epicycles');
  const picture = page.locator('[data-view-cell="drawing"] img');
  await picture.scrollIntoViewIfNeeded();
  await page.evaluate(async count => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
  }, SETTLED_FRAMES);
  await expect(picture).toBeVisible();
  await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
  await page.getByRole('slider', {name: 'Circles', exact: true}).focus();
  const frame = page.frameLocator(CANVAS);
  const canvas = frame.getByRole('slider', {name: 'Drawing progress'});
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 12 circles', {timeout: READY_MS});
  await expect(canvas).toHaveAccessibleDescription(/Drag or use the arrow keys to scrub/);
  const complete = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await canvas.evaluate(async () => {
    for (let frame = 0; frame < 12; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
  });
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).toBe(complete);
  await canvas.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(canvas).toHaveAttribute('aria-valuenow', '98');
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(complete);
  await page.keyboard.press('Home');
  await expect(canvas).toHaveAttribute('aria-valuenow', '0');
  await page.keyboard.press('End');
  await expect(canvas).toHaveAttribute('aria-valuenow', '100');
  const slider = page.getByRole('slider', {name: 'Circles', exact: true});
  await slider.focus();
  await page.keyboard.press('Home');
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 3 circles', {timeout: READY_MS});
  const rough = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await slider.focus();
  await page.keyboard.press('End');
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 50 circles', {timeout: READY_MS});
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(rough);
  await page.getByRole('button', {name: 'Play clock', exact: true}).click();
  await expect(canvas).not.toHaveAttribute('aria-valuenow', '100');
});

test('the drawing waits for Play after startup, scrubbing pauses it, and hiding suspends it', async ({
  page
}) => {
  await page.goto('/examples/epicycles');
  await page.getByRole('slider', {name: 'Circles', exact: true}).focus();
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
  await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 12 circles/, {timeout: READY_MS});
  await expect(canvas).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('button', {name: 'Play clock', exact: true}).scrollIntoViewIfNeeded();
  await settleFrames(page);
  await expect(canvas).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('button', {name: 'Play clock', exact: true}).click();
  await expect(canvas).not.toHaveAttribute('aria-valuenow', '100');
  await canvas.focus();
  await page.keyboard.press('Home');
  await expect(canvas).toHaveAttribute('aria-valuenow', '0');
  await expect(page.getByRole('button', {name: 'Play clock', exact: true})).toBeVisible();
  const box = await canvas.boundingBox();
  await page.mouse.move(box!.x + box!.width / 4, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2, {steps: 5});
  await page.mouse.up();
  await expect(canvas).toHaveAttribute('aria-valuenow', '25');
  await page.getByRole('button', {name: 'Play clock', exact: true}).scrollIntoViewIfNeeded();
  await settleFrames(page);
  await expect(canvas).toHaveAttribute('aria-valuenow', '25');
  await page.getByRole('button', {name: 'Play clock', exact: true}).click();
  await expect(canvas).not.toHaveAttribute('aria-valuenow', '25');
  await page.evaluate(() => window.scrollTo(0, 0));
  await settleFrames(page);
  const hidden = await canvas.getAttribute('aria-valuenow');
  await settleFrames(page);
  await expect(canvas).toHaveAttribute('aria-valuenow', hidden!);
});

/*
 * Helpers.
 */

async function settleFrames(page: Page): Promise<void> {
  await page.evaluate(async count => {
    for (let frame = 0; frame < count; frame += 1) {
      const next = Promise.withResolvers<number>();
      requestAnimationFrame(next.resolve);
      await next.promise;
    }
  }, SETTLED_FRAMES);
}
